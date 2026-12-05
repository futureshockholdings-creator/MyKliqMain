import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar, MapPin, Users, Check, X, Clock } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatNativeDate, formatRelativeDate } from "@/i18n/formatting";

interface EventCardProps {
  event: any;
  currentUserId?: string;
}

const formatEventDate = (dateString: string) => {
  const eventDate = new Date(dateString);
  const formattedDate = formatNativeDate(eventDate, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: eventDate.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
  const formattedTime = formatNativeDate(eventDate, { hour: "numeric", minute: "2-digit" });
  return uiText("{{date}} at {{time}}", { date: formattedDate, time: formattedTime });
};

const formatTimeAgo = (dateString: string) => {
  return formatRelativeDate(dateString);
};

export function EventCard({ event, currentUserId }: EventCardProps) {
  useUiLanguage();
  const [selectedAttendance, setSelectedAttendance] = useState<string | null>(null);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Get current user's attendance status for this event
  const { data: userAttendance } = useQuery<{ status: string }>({
    queryKey: [`/api/events/${event.id}/attendance`],
    enabled: !!currentUserId,
  });

  const currentStatus = userAttendance?.status || null;

  // Mutation to update attendance
  const updateAttendanceMutation = useMutation({
    mutationFn: async (status: string) => {
      return await apiRequest("POST", `/api/events/${event.id}/attendance`, { status });
    },
    onSuccess: (_, status) => {
      setSelectedAttendance(status);
      toast({
        title: "Attendance updated",
        description: `You are now marked as "${status === 'not_going' ? 'not going' : status}" for this event.`,
      });
      
      // Invalidate queries to refresh data
      queryClient.invalidateQueries({ queryKey: [`/api/events/${event.id}/attendance`] });
      queryClient.invalidateQueries({ queryKey: ["/api/kliq-feed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/events"] });
    },
    onError: (error) => {
      console.error("Error updating attendance:", error);
      toast({
        title: "Error",
        description: "Failed to update attendance. Please try again.",
        variant: "destructive",
      });
    },
  });

  const handleAttendanceClick = (status: string) => {
    updateAttendanceMutation.mutate(status);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'going':
        return 'bg-green-500 hover:bg-green-600 text-white border-green-500';
      case 'maybe':
        return 'bg-yellow-500 hover:bg-yellow-600 text-white border-yellow-500';
      case 'not_going':
        return 'bg-red-500 hover:bg-red-600 text-white border-red-500';
      default:
        return 'bg-secondary hover:bg-secondary/90 text-secondary-foreground border-secondary';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'going':
        return <Check className="w-3 h-3" />;
      case 'maybe':
        return <Clock className="w-3 h-3" />;
      case 'not_going':
        return <X className="w-3 h-3" />;
      default:
        return null;
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'going':
        return 'Going';
      case 'maybe':
        return 'Maybe';
      case 'not_going':
        return 'Not Going';
      default:
        return status;
    }
  };

  const displayStatus = selectedAttendance || currentStatus;
  const isUpdating = updateAttendanceMutation.isPending;
  const hasUpdatedDetails = event.updatedAt && event.createdAt &&
    new Date(event.updatedAt).getTime() > new Date(event.createdAt).getTime();

  return (
    <Card className="bg-gradient-to-br from-card to-card/80 border border-primary/30">
      <CardContent className="p-4">
        <div className="space-y-4">
          {/* Event Header */}
          <div className="flex items-center space-x-3">
            <Avatar className="w-10 h-10 border-2 border-primary">
              <AvatarImage src={resolveAssetUrl(event.author.profileImageUrl)} />
              <AvatarFallback className="bg-muted text-foreground">
                {event.author.firstName?.[0] || uiText("U")}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1">
              <p className="font-bold text-primary">
                {event.author.firstName} {event.author.lastName}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatTimeAgo(event.activityDate || event.createdAt)}
              </p>
            </div>
            <Badge variant="secondary" className="text-xs bg-purple-100 text-purple-700">
              {uiText("📅 Event")}
            </Badge>
          </div>

          {/* Event Details */}
          <div className="space-y-3">
            {hasUpdatedDetails && (
              <p className="text-sm font-semibold text-primary">
                {uiText("Updated Event Details")}
              </p>
            )}
            <h3 className="text-lg font-bold text-foreground">{event.title}</h3>
            
            <div className="space-y-2">
              <div className="flex items-center text-sm text-muted-foreground">
                <Calendar className="w-4 h-4 mr-2 text-blue-500" />
                {formatEventDate(event.eventDate)}
              </div>
              
              {event.location && (
                <div className="flex items-center text-sm text-muted-foreground">
                  <MapPin className="w-4 h-4 mr-2 text-red-500" />
                  {event.location}
                </div>
              )}
              
              <div className="flex items-center text-sm text-muted-foreground">
                <Users className="w-4 h-4 mr-2 text-green-500" />
                {event.attendeeCount || 0} {uiText("attending")}
              </div>
            </div>

            {event.description && (
              <p className="text-sm text-muted-foreground bg-muted/30 p-3 rounded-md">
                {event.description}
              </p>
            )}

            {/* Event Media */}
            {event.mediaUrl && (
              <div className="rounded-md overflow-hidden">
                {event.mediaType === 'video' ? (
                  <video
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-96 object-cover"
                    src={event.mediaUrl}
                    data-testid={`video-event-${event.id}`}
                  />
                ) : (
                  <img
                    src={event.mediaUrl}
                    alt={uiText("Event media")}
                    className="w-full max-h-96 object-cover"
                    data-testid={`img-event-${event.id}`}
                  />
                )}
              </div>
            )}
          </div>

          {/* Attendance Buttons */}
          <div className="mt-4 p-4 border-t border-gray-200">
            <div className="flex space-x-2">
              <Button
                onClick={() => handleAttendanceClick('going')}
                disabled={isUpdating}
                className={cn(
                  "flex-1 bg-green-500 hover:bg-green-600 text-white",
                  displayStatus === 'going' && "ring-2 ring-green-300"
                )}
                data-testid={`button-going-${event.id}`}
              >
                {uiText("Going")}
              </Button>
              
              <Button
                onClick={() => handleAttendanceClick('maybe')}
                disabled={isUpdating}
                className={cn(
                  "flex-1 bg-yellow-500 hover:bg-yellow-600 text-white",
                  displayStatus === 'maybe' && "ring-2 ring-yellow-300"
                )}
                data-testid={`button-maybe-${event.id}`}
              >
                {uiText("Maybe")}
              </Button>
              
              <Button
                onClick={() => handleAttendanceClick('not_going')}
                disabled={isUpdating}
                className={cn(
                  "flex-1 bg-red-500 hover:bg-red-600 text-white",
                  displayStatus === 'not_going' && "ring-2 ring-red-300"
                )}
                data-testid={`button-not-going-${event.id}`}
              >
                {uiText("Not Going")}
              </Button>
            </div>
            
            {displayStatus && (
              <div className="mt-2 text-sm text-gray-600">
                {uiText("Your status:")} <span className="font-semibold">{displayStatus === 'not_going' ? uiText("Not Going") : displayStatus}</span>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}