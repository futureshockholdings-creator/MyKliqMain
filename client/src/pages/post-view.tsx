import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { isPostUnavailable, showPostUnavailable } from "@/lib/postAvailability";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Loader2, AlertTriangle } from "lucide-react";
import { buildApiUrl } from "@/lib/apiConfig";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { MemeDisplay } from "@/components/MemeDisplay";
import { MovieconDisplay } from "@/components/MovieconDisplay";
import { ForcedLightSurface } from "@/components/ForcedLightSurface";
import { ImageGallery } from "@/components/ImageGallery";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { displayLanguage } from "@/i18n/formatting";
import { formatEventAnnouncement } from "@/lib/eventAnnouncement";

export default function PostView() {
  useUiLanguage();
  const [, params] = useRoute("/post/:postId");
  const postId = params?.postId;
  const [, navigate] = useLocation();
  const unavailablePostRef = useRef<string | undefined>();
  const password = sessionStorage.getItem("adminPassword") || "";

  const { data: post, isLoading, error, isSuccess, refetch } = useQuery({
    queryKey: ["/api/posts", postId, password],
    queryFn: async () => {
      const response = await fetch(
        buildApiUrl(`/api/posts/${postId}?password=${encodeURIComponent(password)}`)
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(`${response.status}: ${data.message || "Failed to fetch post"}`);
      }
      return response.json();
    },
    enabled: !!postId && !!password,
    staleTime: 0,
    refetchOnMount: "always",
    retry: (count, failure) => !isPostUnavailable(failure) &&
      !/^401:/.test(failure.message) && count < 2,
  });

  useEffect(() => {
    if (!postId || unavailablePostRef.current === postId) return;
    if (!isPostUnavailable(error) && !(isSuccess && !post)) return;
    unavailablePostRef.current = postId;
    showPostUnavailable();
    navigate("/support-admin", { replace: true });
  }, [postId, error, isSuccess, post, navigate]);

  if (!password) {
    return (
      <ForcedLightSurface className="min-h-screen flex items-center justify-center">
        <div className="text-center p-8">
          <AlertTriangle className="h-12 w-12 text-red-500 mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">{uiText("Access Denied")}</h2>
          <p className="text-gray-600">{uiText("Admin credentials required to view this post.")}</p>
          <p className="text-sm text-gray-500 mt-4">
            {uiText("Please log in to the admin panel first, then click \"View Full Post\" from there.")}
          </p>
        </div>
      </ForcedLightSurface>
    );
  }

  if (isLoading) {
    return (
      <ForcedLightSurface className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-gray-500" />
      </ForcedLightSurface>
    );
  }

  if (error) {
    return (
      <ForcedLightSurface className="min-h-screen flex items-center justify-center">
        <div className="text-center p-8">
          <AlertTriangle className="h-12 w-12 text-yellow-500 mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">{uiText("Unable to load post")}</h2>
          <p className="text-gray-600">{(error as Error).message}</p>
          <p className="text-sm text-gray-500 mt-4">
            {uiText("Make sure you're logged in as an admin with the correct password.")}
          </p>
          <div className="flex justify-center gap-3 mt-4">
            <Button onClick={() => refetch()}>{uiText("Try again")}</Button>
            <Button asChild variant="outline"><Link href="/support-admin">{uiText("Back")}</Link></Button>
          </div>
        </div>
      </ForcedLightSurface>
    );
  }

  if (!post) {
    return (
      <ForcedLightSurface className="min-h-screen flex items-center justify-center">
        <div className="text-center p-8">
          <AlertTriangle className="h-12 w-12 text-yellow-500 mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">{uiText("Post not found")}</h2>
          <p className="text-gray-600">{uiText("This post may have been deleted.")}</p>
        </div>
      </ForcedLightSurface>
    );
  }

  return (
    <ForcedLightSurface className="min-h-screen p-4">
      <div className="max-w-2xl lg:max-w-3xl 2xl:max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold mb-4">{uiText("Post Review")}</h1>
        <p className="text-sm text-gray-500 mb-6">{uiText("Post ID: {{postId}}", { "postId": postId })}</p>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center space-x-3">
              <Avatar className="w-12 h-12">
                <AvatarImage src={resolveAssetUrl(post.author?.profileImageUrl)} />
                <AvatarFallback>
                  {post.author?.firstName?.[0] || "?"}
                  {post.author?.lastName?.[0] || ""}
                </AvatarFallback>
              </Avatar>
              <div>
                <p className="font-semibold">
                  {post.author?.firstName} {post.author?.lastName}
                </p>
                <p className="text-sm text-gray-500">
                  {new Date(post.createdAt).toLocaleString(displayLanguage())}
                </p>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {post.content && (
              <p className="text-lg">{formatEventAnnouncement(post.content, post.sourceEventDate)}</p>
            )}

            {(post.mediaUrl || (post.media && post.media.length > 0)) && (
              <div className="rounded-lg overflow-hidden">
                <ImageGallery 
                  media={post.media || []}
                  fallbackUrl={post.mediaUrl}
                  fallbackType={post.mediaType}
                  resolveUrl={resolveAssetUrl}
                  className="max-h-96"
                />
              </div>
            )}

            {post.meme && (
              <div>
                <p className="text-sm text-gray-500 mb-2">{uiText("Meme: {{title}}", { "title": post.meme.title })}</p>
                <MemeDisplay meme={post.meme} className="max-w-md" />
              </div>
            )}

            {post.moviecon && (
              <div>
                <p className="text-sm text-gray-500 mb-2">{uiText("Moviecon: {{title}}", { "title": post.moviecon.title })}</p>
                <MovieconDisplay moviecon={post.moviecon} className="max-w-md" />
              </div>
            )}

            {!post.content && !post.mediaUrl && !post.meme && !post.moviecon && (
              <p className="text-gray-500 italic">{uiText("This post has no visible content.")}</p>
            )}

            <div className="pt-4 border-t text-sm text-gray-500">
              <p>{uiText("Created:")} {new Date(post.createdAt).toLocaleString(displayLanguage())}</p>
              {post.mood && <p>{uiText("Mood: {{mood}}", { "mood": post.mood })}</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </ForcedLightSurface>
  );
}
