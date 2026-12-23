import { Storage, File } from "@google-cloud/storage";
import type { Request, Response } from "express";
import { randomUUID } from "crypto";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

// The object storage client is used to interact with the object storage service.
export const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export class ObjectNotFoundError extends Error {
  constructor() {
    super("Object not found");
    this.name = "ObjectNotFoundError";
    Object.setPrototypeOf(this, ObjectNotFoundError.prototype);
  }
}

// The object storage service is used to interact with the object storage service.
export class ObjectStorageService {
  constructor() {}

  // Gets the public object search paths.
  getPublicObjectSearchPaths(): Array<string> {
    const pathsStr = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
    const paths = Array.from(
      new Set(
        pathsStr
          .split(",")
          .map((path) => path.trim())
          .filter((path) => path.length > 0)
      )
    );
    if (paths.length === 0) {
      throw new Error(
        "PUBLIC_OBJECT_SEARCH_PATHS not set. Create a bucket in 'Object Storage' " +
          "tool and set PUBLIC_OBJECT_SEARCH_PATHS env var (comma-separated paths)."
      );
    }
    return paths;
  }

  // Gets the private object directory.
  getPrivateObjectDir(): string {
    const dir = process.env.PRIVATE_OBJECT_DIR || "";
    if (!dir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }
    return dir;
  }

  // Search for a public object from the search paths.
  async searchPublicObject(filePath: string): Promise<File | null> {
    for (const searchPath of this.getPublicObjectSearchPaths()) {
      const fullPath = `${searchPath}/${filePath}`;

      // Full path format: /<bucket_name>/<object_name>
      const { bucketName, objectName } = parseObjectPath(fullPath);
      const bucket = objectStorageClient.bucket(bucketName);
      const file = bucket.file(objectName);

      // Check if file exists
      const [exists] = await file.exists();
      if (exists) {
        return file;
      }
    }

    return null;
  }

  // Downloads an object to the response with Range request support for video playback.
  async downloadObject(file: File, res: Response, cacheTtlSec: number = 3600, req?: Request) {
    try {
      const [metadata] = await file.getMetadata();
      const contentType = metadata.contentType || "application/octet-stream";
      const fileSize = parseInt(String(metadata.size), 10);

      if (!Number.isSafeInteger(fileSize) || fileSize < 0) {
        throw new Error("Stored file size is unavailable");
      }

      // Express's range parser supports suffix ranges and clamps an oversized
      // end to EOF. Advertising bytes that do not exist stalls mobile players.
      const rangeHeader = req?.headers.range;
      const ranges = req && req.method !== "HEAD" && rangeHeader &&
        /^bytes=/i.test(rangeHeader)
        ? req.range(fileSize, { combine: true })
        : undefined;
      res.set({
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
        "Cache-Control": `public, max-age=${cacheTtlSec}, no-transform`,
      });
      if (ranges === -1) {
        res.status(416).set("Content-Range", `bytes */${fileSize}`).end();
        return;
      }
      // Ignore malformed/multipart ranges and send a normal full response
      // rather than claiming to support a multipart body we did not generate.
      const range = ranges && typeof ranges !== "number" &&
        ranges.type === "bytes" && ranges.length === 1 ? ranges[0] : undefined;
      res.status(range ? 206 : 200);
      if (range) {
        res.set("Content-Range", `bytes ${range.start}-${range.end}/${fileSize}`);
      }
      res.set("Content-Length", String(range ? range.end - range.start + 1 : fileSize));
      if (req?.method === "HEAD" || fileSize === 0) {
        res.end();
        return;
      }

      const stream = file.createReadStream(range ? { start: range.start, end: range.end } : {});
      // Seeking or leaving a page cancels the previous request. Stop reading
      // storage immediately instead of keeping large video streams alive.
      res.once("close", () => stream.destroy());
      stream.on("error", () => {
        console.error("[ObjectStorage] File stream interrupted");
        if (!res.headersSent) {
          res.removeHeader("Content-Length");
          res.removeHeader("Content-Range");
          res.status(500).json({ error: "Error streaming file" });
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    } catch (error) {
      console.error("Error downloading file:", error);
      if (!res.headersSent) {
        res.status(500).json({ error: "Error downloading file" });
      }
    }
  }

  // Gets the upload URL for an object entity.
  async getObjectEntityUploadURL(): Promise<string> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }

    const objectId = randomUUID();
    const fullPath = `${privateObjectDir}/uploads/${objectId}`;

    const { bucketName, objectName } = parseObjectPath(fullPath);

    // Sign URL for PUT method with TTL
    return signObjectURL({
      bucketName,
      objectName,
      method: "PUT",
      ttlSec: 900,
    });
  }

  // Upload a file buffer directly to object storage
  async uploadBuffer(buffer: Buffer, fileName: string, contentType: string): Promise<string> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }

    const fullPath = `${privateObjectDir}/${fileName}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const bucket = objectStorageClient.bucket(bucketName);
    const file = bucket.file(objectName);

    // Upload the buffer
    await file.save(buffer, {
      metadata: {
        contentType,
      },
    });

    // Return a URL that can be used to access the file
    return `/objects/${fileName}`;
  }

  // Stream a local file from disk directly to object storage (avoids buffering large videos in RAM)
  async uploadFileFromPath(localPath: string, fileName: string, contentType: string): Promise<string> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) {
      throw new Error(
        "PRIVATE_OBJECT_DIR not set. Create a bucket in 'Object Storage' " +
          "tool and set PRIVATE_OBJECT_DIR env var."
      );
    }

    const fullPath = `${privateObjectDir}/${fileName}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const bucket = objectStorageClient.bucket(bucketName);

    await bucket.upload(localPath, {
      destination: objectName,
      resumable: true,
      metadata: {
        contentType,
      },
    });

    return `/objects/${fileName}`;
  }

  // Read an object from private storage into a Buffer (returns null if not found)
  async downloadBuffer(fileName: string): Promise<Buffer | null> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) return null;
    const fullPath = `${privateObjectDir}/${fileName}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [buffer] = await file.download();
    return buffer;
  }

  // Check if an object exists in private storage
  async objectExists(fileName: string): Promise<boolean> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) return false;
    const fullPath = `${privateObjectDir}/${fileName}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    const [exists] = await file.exists();
    return exists;
  }

  // Stream an object from private storage directly to an Express response
  async streamPrivateFile(
    fileName: string,
    res: Response,
    contentType: string,
    cacheControl: string
  ): Promise<boolean> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) return false;
    const fullPath = `${privateObjectDir}/${fileName}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    const [exists] = await file.exists();
    if (!exists) return false;

    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", cacheControl);
    await new Promise<void>((resolve, reject) => {
      const stream = file.createReadStream();
      stream.on("error", (err) => {
        if (!res.headersSent) res.status(500).end();
        reject(err);
      });
      res.on("finish", resolve);
      stream.pipe(res);
    });
    return true;
  }

  // Delete an object from private storage (ignores missing files)
  async deletePrivateFile(fileName: string): Promise<void> {
    const privateObjectDir = this.getPrivateObjectDir();
    if (!privateObjectDir) return;
    const fullPath = `${privateObjectDir}/${fileName}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    await file.delete({ ignoreNotFound: true });
  }

  // Public upload URL for memes (they need to be publicly accessible)
  async getPublicMemeUploadURL(): Promise<string> {
    const publicPaths = this.getPublicObjectSearchPaths();
    if (!publicPaths || publicPaths.length === 0) {
      throw new Error(
        "PUBLIC_OBJECT_SEARCH_PATHS not set. Create a public bucket in 'Object Storage' " +
          "tool and set PUBLIC_OBJECT_SEARCH_PATHS env var."
      );
    }

    // Use the first public path for meme uploads
    const publicPath = publicPaths[0];
    const objectId = randomUUID();
    const fullPath = `${publicPath}/memes/${objectId}`;

    const { bucketName, objectName } = parseObjectPath(fullPath);

    // Sign URL for PUT method with TTL
    return signObjectURL({
      bucketName,
      objectName,
      method: "PUT",
      ttlSec: 900,
    });
  }

  // Gets the object entity file from the object path.
  async getObjectEntityFile(objectPath: string): Promise<File> {
    if (!objectPath.startsWith("/objects/")) {
      throw new ObjectNotFoundError();
    }

    const parts = objectPath.slice(1).split("/");
    if (parts.length < 2) {
      throw new ObjectNotFoundError();
    }

    const entityId = parts.slice(1).join("/");
    let entityDir = this.getPrivateObjectDir();
    if (!entityDir.endsWith("/")) {
      entityDir = `${entityDir}/`;
    }
    const objectEntityPath = `${entityDir}${entityId}`;
    const { bucketName, objectName } = parseObjectPath(objectEntityPath);
    const bucket = objectStorageClient.bucket(bucketName);
    const objectFile = bucket.file(objectName);
    const [exists] = await objectFile.exists();
    if (!exists) {
      throw new ObjectNotFoundError();
    }
    return objectFile;
  }

  normalizeObjectEntityPath(rawPath: string): string {
    if (!rawPath.startsWith("https://storage.googleapis.com/")) {
      return rawPath;
    }
  
    const url = new URL(rawPath);
    const rawObjectPath = url.pathname;
  
    let objectEntityDir = this.getPrivateObjectDir();
    if (!objectEntityDir.endsWith("/")) {
      objectEntityDir = `${objectEntityDir}/`;
    }
    
    const normalizedRawPath = rawObjectPath.startsWith('/') ? rawObjectPath.slice(1) : rawObjectPath;
    
    if (normalizedRawPath.startsWith(objectEntityDir)) {
      const entityId = normalizedRawPath.slice(objectEntityDir.length);
      return `/objects/${entityId}`;
    }
    
    const dirParts = objectEntityDir.split('/');
    if (dirParts.length > 1) {
      const pathWithoutBucket = dirParts.slice(1).join('/');
      if (pathWithoutBucket && normalizedRawPath.includes(pathWithoutBucket)) {
        const idx = normalizedRawPath.indexOf(pathWithoutBucket);
        const entityId = normalizedRawPath.slice(idx + pathWithoutBucket.length);
        return `/objects/${entityId}`;
      }
    }
    
    const uploadsIdx = rawObjectPath.indexOf('/uploads/');
    if (uploadsIdx !== -1) {
      const entityId = rawObjectPath.slice(uploadsIdx + 1);
      return `/objects/${entityId}`;
    }
  
    return rawObjectPath;
  }
}

function parseObjectPath(path: string): {
  bucketName: string;
  objectName: string;
} {
  if (!path.startsWith("/")) {
    path = `/${path}`;
  }
  const pathParts = path.split("/");
  if (pathParts.length < 3) {
    throw new Error("Invalid path: must contain at least a bucket name");
  }

  const bucketName = pathParts[1];
  const objectName = pathParts.slice(2).join("/");

  return {
    bucketName,
    objectName,
  };
}

async function signObjectURL({
  bucketName,
  objectName,
  method,
  ttlSec,
}: {
  bucketName: string;
  objectName: string;
  method: "GET" | "PUT" | "DELETE" | "HEAD";
  ttlSec: number;
}): Promise<string> {
  const request = {
    bucket_name: bucketName,
    object_name: objectName,
    method,
    expires_at: new Date(Date.now() + ttlSec * 1000).toISOString(),
  };
  const response = await fetch(
    `${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
    }
  );
  if (!response.ok) {
    throw new Error(
      `Failed to sign object URL, errorcode: ${response.status}, ` +
        `make sure you're running on Replit`
    );
  }

  const { signed_url: signedURL } = await response.json();
  return signedURL;
}