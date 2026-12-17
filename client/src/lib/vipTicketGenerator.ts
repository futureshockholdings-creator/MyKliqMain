/**
 * Generates a crisp personalized MyKliq VIP Ticket PNG right on the user's device
 * using HTML5 Canvas (~25ms, zero network wait so iOS Safari's Web Share gesture never expires).
 */

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawNotchedTicketPath(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  notchR: number
) {
  const hw = w / 2;
  const hh = h / 2;
  ctx.beginPath();
  // Top edge left of notch
  ctx.moveTo(-hw + r, -hh);
  ctx.lineTo(-notchR, -hh);
  // Top semicircular notch curving inward
  ctx.arc(0, -hh, notchR, Math.PI, 0, true);
  // Top edge right of notch
  ctx.lineTo(hw - r, -hh);
  ctx.quadraticCurveTo(hw, -hh, hw, -hh + r);
  // Right edge
  ctx.lineTo(hw, hh - r);
  ctx.quadraticCurveTo(hw, hh, hw - r, hh);
  // Bottom edge right of notch
  ctx.lineTo(notchR, hh);
  // Bottom semicircular notch curving inward
  ctx.arc(0, hh, notchR, 0, Math.PI, true);
  // Bottom edge left of notch
  ctx.lineTo(-hw + r, hh);
  ctx.quadraticCurveTo(-hw, hh, -hw, hh - r);
  // Left edge
  ctx.lineTo(-hw, -hh + r);
  ctx.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  ctx.closePath();
}

export async function generateVipTicketFile(
  firstName: string,
  inviteCode: string
): Promise<File | null> {
  if (typeof document === "undefined") return null;

  const width = 900;
  const height = 1200;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // 1. Deep midnight purple-black backdrop with radial ambient glow
  const bgGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    40,
    width * 0.5,
    height * 0.48,
    width * 0.78
  );
  bgGrad.addColorStop(0, "#4c1d6e");
  bgGrad.addColorStop(0.45, "#210b36");
  bgGrad.addColorStop(1, "#08040e");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Neon magenta-pink halo behind ticket
  const haloGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.51,
    30,
    width * 0.5,
    height * 0.51,
    420
  );
  haloGrad.addColorStop(0, "rgba(244, 114, 182, 0.85)");
  haloGrad.addColorStop(0.45, "rgba(192, 38, 211, 0.42)");
  haloGrad.addColorStop(1, "rgba(126, 34, 206, 0)");
  ctx.fillStyle = haloGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient stars
  const stars = [
    { x: 130, y: 120, r: 4, c: "rgba(249, 168, 212, 0.7)" },
    { x: 770, y: 160, r: 3, c: "rgba(233, 213, 255, 0.65)" },
    { x: 760, y: 970, r: 4, c: "rgba(253, 224, 71, 0.6)" },
    { x: 145, y: 940, r: 3.5, c: "rgba(244, 114, 182, 0.65)" },
  ];
  for (const s of stars) {
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fillStyle = s.c;
    ctx.fill();
  }

  // 3. Top Heading: YOU'RE INVITED (with soft neon pink glow)
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "900 108px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.shadowColor = "rgba(244, 114, 182, 0.95)";
  ctx.shadowBlur = 32;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("YOU'RE", width / 2, 130);
  ctx.fillText("INVITED", width / 2, 232);
  ctx.restore();

  // 4. Tilted Pearl Iridescent Notched VIP Ticket
  ctx.save();
  ctx.translate(width / 2, 625);
  ctx.rotate((3.5 * Math.PI) / 180);

  const ticketW = 500;
  const ticketH = 610;

  // Ticket outer neon glow + drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(236, 72, 153, 0.85)";
  ctx.shadowBlur = 54;
  drawNotchedTicketPath(ctx, ticketW, ticketH, 34, 56);
  const pearlGrad = ctx.createLinearGradient(-ticketW / 2, -ticketH / 2, ticketW / 2, ticketH / 2);
  pearlGrad.addColorStop(0, "#dff4ff");
  pearlGrad.addColorStop(0.36, "#f6f3ff");
  pearlGrad.addColorStop(0.7, "#fde7f6");
  pearlGrad.addColorStop(1, "#dff6ff");
  ctx.fillStyle = pearlGrad;
  ctx.fill();
  ctx.restore();

  // Crisp white highlight border on ticket
  drawNotchedTicketPath(ctx, ticketW, ticketH, 34, 56);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
  ctx.lineWidth = 3;
  ctx.stroke();

  // INVITE ONLY top label
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#5b5375";
  ctx.font = "800 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("I N V I T E   O N L Y", 0, -196);

  // Inner embossed frame
  drawRoundedRectPath(ctx, -206, -150, 412, 305, 34);
  const innerGrad = ctx.createLinearGradient(-206, -150, 206, 155);
  innerGrad.addColorStop(0, "rgba(255, 255, 255, 0.74)");
  innerGrad.addColorStop(1, "rgba(236, 228, 255, 0.36)");
  ctx.fillStyle = innerGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(107, 99, 133, 0.28)";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Embossed MyKliq brand wordmark
  ctx.font = "900 92px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.fillText("MyKliq", 0, -40);
  const brandGrad = ctx.createLinearGradient(0, -88, 0, 8);
  brandGrad.addColorStop(0, "#9ca3af");
  brandGrad.addColorStop(0.5, "#6b7280");
  brandGrad.addColorStop(1, "#374151");
  ctx.fillStyle = brandGrad;
  ctx.fillText("MyKliq", 0, -43);

  // 4-point star sparkle on MyKliq
  ctx.save();
  ctx.translate(68, -82);
  ctx.shadowColor = "#f472b6";
  ctx.shadowBlur = 16;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.lineTo(5, -5);
  ctx.lineTo(24, 0);
  ctx.lineTo(5, 5);
  ctx.lineTo(0, 24);
  ctx.lineTo(-5, 5);
  ctx.lineTo(-24, 0);
  ctx.lineTo(-5, -5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Personalized sender line ("FROM MARCUS")
  const cleanName = (firstName || "").trim();
  if (cleanName) {
    ctx.fillStyle = "#6d28d9";
    ctx.font = "800 26px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
    ctx.fillText(`FROM ${cleanName.toUpperCase()}`, 0, 32);
  }

  // Dark pill with golden monospace invite code
  const cleanCode = (inviteCode || "").trim();
  if (cleanCode) {
    const pillW = 300;
    const pillH = 54;
    drawRoundedRectPath(ctx, -pillW / 2, 66, pillW, pillH, 14);
    ctx.fillStyle = "#1f1635";
    ctx.fill();
    ctx.fillStyle = "#fde047";
    ctx.font = "800 28px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
    ctx.fillText(cleanCode, 0, 94);
  }

  // ADMIT ONE bottom label
  ctx.fillStyle = "#5b5375";
  ctx.font = "800 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("A D M I T   O N E", 0, 206);

  ctx.restore();

  // 5. Bottom bold gold-outlined "tap to open"
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "900 72px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.lineJoin = "round";
  ctx.lineWidth = 18;
  ctx.strokeStyle = "#451a03";
  ctx.strokeText("tap to open", width / 2, 1055);
  ctx.shadowColor = "rgba(250, 204, 21, 0.5)";
  ctx.shadowBlur = 18;
  ctx.fillStyle = "#fde047";
  ctx.fillText("tap to open", width / 2, 1055);
  ctx.restore();

  // Subtle tagline
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(233, 213, 255, 0.85)";
  ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
  ctx.fillText("MYKLIQ • YOUR PEOPLE • YOUR PLACE", width / 2, 1130);

  return new Promise<File | null>((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        const safeFileCode = (cleanCode || "invite").replace(/[^a-zA-Z0-9_-]/g, "");
        resolve(
          new File([blob], `MyKliq-VIP-Invite-${safeFileCode}.png`, {
            type: "image/png",
          })
        );
      },
      "image/png",
      0.95
    );
  });
}
