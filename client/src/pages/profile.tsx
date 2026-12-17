import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { resolveAssetUrl, resolveProfileImageUrl } from "@/lib/apiConfig";
import { enhancedCache } from "@/lib/enterprise/enhancedCache";

import { ProfileSettings } from "@/components/ProfileSettings";
import { ProfileDetailsDisplay } from "@/components/ProfileDetailsDisplay";
import { MusicUploader } from "@/components/MusicUploader";
import { ProfileMusicPlayer } from "@/components/ProfileMusicPlayer";
import { ObjectUploader } from "@/components/ObjectUploader";
import { applyProfileImageUpdate } from "@/lib/profileImageCache";
import { InviteCard } from "@/components/InviteCard";
import { getInviteMessage, shareInvite } from "@/lib/deviceDetection";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Camera, Share2 } from "lucide-react";
import { PageWrapper } from "@/components/PageWrapper";



import { type User } from "@shared/schema";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

export default function Profile() {
  useUiLanguage();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Onboarding invite modal — shown once when redirected from signup with ?newUser=true
  const [showOnboardingModal, setShowOnboardingModal] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("newUser") === "true";
  });

  // Remove the ?newUser=true param from the URL without a reload so the modal only shows once
  useEffect(() => {
    if (showOnboardingModal) {
      const url = new URL(window.location.href);
      url.searchParams.delete("newUser");
      window.history.replaceState({}, "", url.toString());
    }
  }, [showOnboardingModal]);





  // Query for birthday users today
  const { data: birthdayUsers = [] } = useQuery<(User & { alreadySentThisYear?: boolean })[]>({
    queryKey: ["/api/birthdays/today"],
  });

  const sendBirthdayMessageMutation = useMutation({
    mutationFn: async ({ birthdayUserId, message }: { birthdayUserId: string, message: string }) => {
      return await apiRequest("POST", "/api/birthdays/send-message", { birthdayUserId, message });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/birthdays/today"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/posts"] });
      toast({
        title: uiText("Success"),
        description: uiText("Birthday message sent!"),
      });
    },
    onError: (error) => {
      const isAlreadySent = /already sent/i.test(error.message || "");
      if (isAlreadySent) {
        queryClient.invalidateQueries({ queryKey: ["/api/birthdays/today"] });
      }
      const errorMessage = isAlreadySent
        ? "You've already sent a birthday message this year"
        : "Failed to send birthday message";
      toast({
        title: isAlreadySent ? uiText("Birthday Wish Sent") : uiText("Error"),
        description: errorMessage,
        variant: isAlreadySent ? "default" : "destructive",
      });
    },
  });

  // Profile picture upload handlers
  const handleGetUploadParameters = async (_file: { name: string; type: string; size: number }) => {
    const response = await apiRequest("POST", "/api/objects/upload", {});
    return {
      method: "PUT" as const,
      url: response.uploadURL,
    };
  };

  const updateProfilePictureMutation = useMutation({
    mutationFn: async (profileImageURL: string) => {
      return await apiRequest("PUT", "/api/user/profile-picture", { profileImageURL: profileImageURL });
    },
    onSuccess: async (updatedUser) => {
      await applyProfileImageUpdate(queryClient, "profileImageUrl", updatedUser);
      (window as any).__profileCacheKey = Date.now();
      
      toast({
        title: uiText("Success"),
        description: uiText("Profile picture updated successfully!"),
      });
    },
  });

  const handleProfilePictureComplete = async (result: any) => {
    if (result.successful && result.successful[0]) {
      // Strip query parameters from presigned URL to get the actual file URL
      const presignedUrl = result.successful[0].uploadURL || '';
      const uploadURL = presignedUrl.split('?')[0];
      if (!uploadURL) throw new Error("Uploaded image URL was not returned");
      await updateProfilePictureMutation.mutateAsync(uploadURL);
    }
  };

  // Background image upload handlers
  const handleBackgroundGetUploadParameters = async (_file: { name: string; type: string; size: number }) => {
    const response = await apiRequest("POST", "/api/objects/upload", {});
    return {
      method: "PUT" as const,
      url: response.uploadURL,
    };
  };

  const updateBackgroundMutation = useMutation({
    mutationFn: async (backgroundUrl: string) => {
      return await apiRequest("PATCH", "/api/user/background", { backgroundImageUrl: backgroundUrl });
    },
    onSuccess: async (updatedUser) => {
      await applyProfileImageUpdate(queryClient, "backgroundImageUrl", updatedUser);
      
      toast({
        title: uiText("Success"),
        description: uiText("Background image updated successfully"),
      });
    },
  });

  const handleBackgroundComplete = async (result: any) => {
    if (result.successful && result.successful[0]) {
      // Strip query parameters from presigned URL to get the actual file URL
      const presignedUrl = result.successful[0].uploadURL || '';
      const uploadURL = presignedUrl.split('?')[0];
      if (!uploadURL) throw new Error("Uploaded image URL was not returned");
      await updateBackgroundMutation.mutateAsync(uploadURL);
    }
  };



  if (!user) {
    return <div>{uiText("Loading...")}</div>;
  }

  const typedUser = user as User;
  const hasInviteInfo = !!(typedUser.inviteCode && typedUser.firstName);
  
  // Resolve asset URLs to absolute URLs for split deployment (AWS Amplify + Replit)
  const resolvedBackgroundUrl = resolveAssetUrl(typedUser.backgroundImageUrl);
  const resolvedProfileUrl = resolveAssetUrl(typedUser.profileImageUrl);
  
  // Debug: Log the current background URL on every render
  console.log('[Profile Render] backgroundImageUrl:', typedUser.backgroundImageUrl, '-> resolved:', resolvedBackgroundUrl);

  return (
    <PageWrapper showFooter={true}>
      {/* Onboarding invite modal — full-screen takeover shown once after signup */}
      {hasInviteInfo && showOnboardingModal && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background/95 backdrop-blur-sm p-6">
          <div className="w-full max-w-md space-y-6">
            <div className="text-center space-y-2">
              <div className="text-5xl">🎉</div>
              <h1 className="text-2xl font-bold text-foreground">{uiText("Welcome to MyKliq!")}</h1>
              <p className="text-muted-foreground text-sm">
                {uiText("Your kliq is ready. Share your invite code with people you want to connect with.")}
              </p>
            </div>

            <InviteCard
              firstName={typedUser.firstName!}
              inviteCode={typedUser.inviteCode!}
              kliqClosed={typedUser.kliqClosed ?? false}
              showNote={false}
            />

            <p className="text-xs text-muted-foreground text-center">
              {uiText("Copy the message above and share it with anyone you'd like to invite.")}
            </p>

            <div className="flex flex-col gap-3">
              <Button
                className="w-full bg-primary hover:bg-primary/90 text-primary-foreground gap-2 py-6 text-base"
                onClick={async () => {
                  try {
                    await shareInvite(typedUser.firstName!, typedUser.inviteCode!);
                  } catch {
                    navigator.clipboard.writeText(getInviteMessage(typedUser.firstName!, typedUser.inviteCode!)).catch(() => {});
                  }
                  setShowOnboardingModal(false);
                }}
              >
                <Share2 className="w-5 h-5" />
                {uiText("Share VIP Invite")}
              </Button>
              <Button
                variant="ghost"
                className="w-full text-muted-foreground hover:text-foreground"
                onClick={() => setShowOnboardingModal(false)}
              >
                {uiText("Maybe Later")}
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="w-full max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px] mx-auto p-4 md:p-6">
        <div className="space-y-4 md:space-y-6">
        {/* Profile Picture & Background Section */}
        <Card>
          <CardHeader>
            <CardTitle className="text-card-foreground">{uiText("Profile Picture & Background")}</CardTitle>
            <CardDescription>{uiText("Upload and manage your profile picture and background wallpaper")}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div 
              key={resolvedBackgroundUrl || "no-bg"}
              className="relative h-48 bg-gradient-to-br from-primary/20 to-secondary/20 bg-cover bg-center bg-no-repeat"
              style={{
                backgroundImage: resolvedBackgroundUrl 
                  ? `url("${resolvedBackgroundUrl}?t=${Date.now()}")` 
                  : undefined,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat'
              }}
            >
              {/* Background overlay for better text readability */}
              <div className="absolute inset-0 bg-black/20"></div>
              
              {/* Profile Avatar positioned on the right */}
              <div className="absolute bottom-4 right-4">
                <div className="relative">
                  <Avatar className="w-24 h-24 border-4 border-white shadow-lg">
                    <AvatarImage 
                      src={resolveProfileImageUrl(typedUser.profileImageUrl, typedUser.updatedAt)} 
                      alt={uiText("Profile picture")} 
                      className="object-cover"
                    />
                    <AvatarFallback className="bg-white text-primary text-2xl">
                      {typedUser.firstName?.[0] || uiText("U")}
                    </AvatarFallback>
                  </Avatar>
                  
                  {/* Camera Icon for Profile Picture */}
                  <div className="absolute -bottom-1 -right-1">
                    <ObjectUploader
                      maxNumberOfFiles={1}
                      maxFileSize={15728640} // 15MB limit for profile pictures
                      onGetUploadParameters={handleGetUploadParameters}
                      onComplete={handleProfilePictureComplete}
                      buttonClassName="!p-2 !rounded-full !bg-primary !text-primary-foreground hover:!bg-primary/90 !border-2 !border-white !shadow-lg"
                      allowedFileTypes={[
                        'image/jpeg',
                        'image/jpg', 
                        'image/png',
                        'image/gif',
                        'image/webp',
                        'image/bmp',
                        'image/tiff',
                        'image/tif',
                        'image/svg+xml',
                        'image/avif',
                        'image/heic',
                        'image/heif'
                      ]}
                    >
                      <Camera className="w-4 h-4" />
                    </ObjectUploader>
                  </div>
                </div>
              </div>
              
              {/* Camera Icon for Background Wallpaper */}
              <div className="absolute top-4 right-4">
                <ObjectUploader
                  maxNumberOfFiles={1}
                  maxFileSize={52428800} // 50MB limit for background images
                  onGetUploadParameters={handleBackgroundGetUploadParameters}
                  onComplete={handleBackgroundComplete}
                  buttonClassName="!p-3 !rounded-full !bg-white/90 !text-black hover:!bg-white !border-2 !border-primary/20 !shadow-lg backdrop-blur-sm"
                  allowedFileTypes={[
                    'image/jpeg',
                    'image/jpg', 
                    'image/png',
                    'image/gif',
                    'image/webp',
                    'image/bmp',
                    'image/tiff',
                    'image/tif',
                    'image/svg+xml',
                    'image/avif',
                    'image/heic',
                    'image/heif'
                  ]}
                >
                  <div className="flex items-center gap-2">
                    <Camera className="w-4 h-4" />
                      <span className="text-xs font-medium hidden sm:block">{uiText("Background")}</span>
                  </div>
                </ObjectUploader>
              </div>
            </div>
            
            <div className="p-4">
              <p className="text-sm text-muted-foreground text-right">
                {uiText("Click the camera icons to upload your profile picture (15MB max) or background wallpaper (50MB max)")}
              </p>
              <p className="text-xs text-muted-foreground text-right mt-1">
                {uiText("Supported formats: JPEG, PNG, GIF, WebP, BMP, TIFF, SVG, AVIF, HEIC/HEIF")}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Profile Settings & Details Section */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-card-foreground">{uiText("Profile Information")}</CardTitle>
              <ProfileSettings user={typedUser} />
            </div>
            <CardDescription>{uiText("Your personal details, interests, and preferences")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileDetailsDisplay user={typedUser} />
          </CardContent>
        </Card>



        {birthdayUsers.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-card-foreground">{uiText("Birthdays Today!")}</CardTitle>
              <CardDescription>{uiText("Send birthday wishes to your kliq members")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {birthdayUsers.map((birthdayUser) => {
                  if (birthdayUser.id === typedUser.id) return null; // Don't show own birthday
                  const alreadySent = Boolean(birthdayUser.alreadySentThisYear);
                  
                  return (
                    <div key={birthdayUser.id} className="flex items-center justify-between p-3 border rounded-lg">
                      <div className="flex items-center space-x-3">
                        <Avatar className="w-10 h-10 shrink-0">
                          <AvatarImage
                            src={resolveProfileImageUrl(birthdayUser.profileImageUrl, birthdayUser.updatedAt)}
                            alt={uiText("{{name}}'s avatar", { name: birthdayUser.firstName ?? "" })}
                            className="object-cover"
                          />
                          <AvatarFallback className="bg-muted text-foreground font-semibold">
                            {`${birthdayUser.firstName?.[0] || ""}${birthdayUser.lastName?.[0] || ""}`.toUpperCase() || "?"}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <div className="font-medium">{birthdayUser.firstName} {birthdayUser.lastName}</div>
                          <div className="text-sm text-muted-foreground">{uiText("It's their birthday!")}</div>
                        </div>
                      </div>
                      <Button
                        onClick={() => sendBirthdayMessageMutation.mutate({ 
                          birthdayUserId: birthdayUser.id, 
                          message: "Hope you have the best day ever! 🎉"
                        })}
                        disabled={alreadySent || sendBirthdayMessageMutation.isPending}
                        variant={alreadySent ? "secondary" : "default"}
                        size="sm"
                        data-testid={`button-birthday-${birthdayUser.id}`}
                      >
                        {alreadySent
                          ? uiText("Birthday Wish Sent")
                          : sendBirthdayMessageMutation.isPending
                            ? uiText("Sending...")
                            : uiText("Send Birthday Wish")}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Profile Music Section */}
        <Card className="bg-card border-border">
          <CardHeader>
            <CardTitle className="text-card-foreground">{uiText("Profile Music")}</CardTitle>
            <CardDescription className="text-muted-foreground">{uiText("Add music that plays when people visit your profile")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Current Profile Music Player (if music exists) */}
            {(user as User)?.profileMusicUrls && (user as User)?.profileMusicUrls?.length > 0 && (user as User)?.profileMusicTitles && (
              <div>
                <Label className="text-sm font-medium text-foreground">{uiText("Current Profile Music")}</Label>
                <div className="mt-2">
                  <ProfileMusicPlayer
                    musicUrls={((user as User).profileMusicUrls || []).map((u: string) => resolveAssetUrl(u) || u)}
                    musicTitles={(user as User).profileMusicTitles!}
                    autoPlay={true}
                  />
                </div>
              </div>
            )}
            
            {/* Music Upload/Management */}
            <div>
              <Label className="text-sm font-medium text-foreground">{uiText("Profile Music Settings")}</Label>
              <div className="mt-2">
                <MusicUploader
                  currentMusicUrls={(user as User)?.profileMusicUrls || []}
                  currentMusicTitles={(user as User)?.profileMusicTitles || []}
                  userId={(user as User)?.id!}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        </div>
      </div>
    </PageWrapper>
  );
}