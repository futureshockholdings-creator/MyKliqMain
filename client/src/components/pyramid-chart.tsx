import { useState, useRef, useEffect, forwardRef } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MessageCircle, Phone, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveAssetUrl } from "@/lib/apiConfig";
import { useLocation } from "wouter";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

interface Friend {
  id: string;
  firstName?: string;
  lastName?: string;
  profileImageUrl?: string;
  rank: number;
}

interface PyramidChartProps {
  friends: Friend[];
  onRankChange?: (friendId: string, newRank: number) => void;
  onMessage?: (friendId: string, friendName: string) => void;
  onVideoCall?: (participantIds: string[]) => void;
  onRemove?: (friendId: string) => void;
  maxFriends?: number;
  kliqName?: string;
  kliqLeftEmoji?: string;
  kliqRightEmoji?: string;
  kliqClosed?: boolean;
  onCloseKliq?: () => void;
  isClosingKliq?: boolean;
  onJoinKliq?: () => void;
}

export const PyramidChart = forwardRef<HTMLDivElement, PyramidChartProps>(function PyramidChart({ friends, onRankChange, onMessage, onVideoCall, onRemove, maxFriends = 28, kliqName, kliqLeftEmoji = '🏆', kliqRightEmoji = '🏆', kliqClosed, onCloseKliq, isClosingKliq, onJoinKliq }, ref) {
  useUiLanguage();
  const [draggedFriend, setDraggedFriend] = useState<Friend | null>(null);
  const [showRemoveButton, setShowRemoveButton] = useState<string | null>(null);
  const [isHolding, setIsHolding] = useState<string | null>(null);
  const [_, setLocation] = useLocation();
  const holdTimer = useRef<NodeJS.Timeout | null>(null);
  const vibrateTimer = useRef<NodeJS.Timeout | null>(null);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearTimeout(holdTimer.current!);
      clearInterval(vibrateTimer.current!);
    };
  }, []);

  // Handle click outside to cancel remove action
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // Check if we're in remove mode
      if (showRemoveButton) {
        const target = event.target as Element;
        // Check if the click is outside any friend avatar or remove button
        const isClickOnFriend = target.closest('[data-testid^="friend-avatar-"]');
        const isClickOnRemoveButton = target.closest('[data-testid^="button-remove-"]');
        
        if (!isClickOnFriend && !isClickOnRemoveButton) {
          // Cancel the remove action
          setShowRemoveButton(null);
          setIsHolding(null);
          clearTimeout(holdTimer.current!);
          clearInterval(vibrateTimer.current!);
          
          // Stop vibration if it was running
          if (navigator.vibrate) {
            navigator.vibrate(0);
          }
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showRemoveButton]);

  const getInitials = (friend: Friend) => {
    const first = friend.firstName?.[0] || "";
    const last = friend.lastName?.[0] || "";
    return first + last || "?";
  };

  const getName = (friend: Friend) => {
    const first = friend.firstName || "";
    const last = friend.lastName ? ` ${friend.lastName[0]}.` : "";
    return first + last || "Unknown";
  };

  // Sort friends by rank for pyramid layout
  const sortedFriends = [...friends].sort((a, b) => a.rank - b.rank);
  
  // Organize friends into pyramid rows: 1, 2, 3, 4, 5, 6, 7 (total: 28)
  const pyramidRows = [
    sortedFriends.slice(0, 1),    // Top: 1 friend (rank 1)
    sortedFriends.slice(1, 3),    // Second: 2 friends (ranks 2-3)
    sortedFriends.slice(3, 6),    // Third: 3 friends (ranks 4-6)
    sortedFriends.slice(6, 10),   // Fourth: 4 friends (ranks 7-10)
    sortedFriends.slice(10, 15),  // Fifth: 5 friends (ranks 11-15)
    sortedFriends.slice(15, 21),  // Sixth: 6 friends (ranks 16-21)
    sortedFriends.slice(21, 28)   // Bottom: 7 friends (ranks 22-28)
  ].filter(row => row.length > 0);

  const handleDragStart = (friend: Friend) => {
    setDraggedFriend(friend);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (targetFriend: Friend) => {
    if (draggedFriend && onRankChange && draggedFriend.id !== targetFriend.id) {
      const targetRank = targetFriend.rank;
      console.log(`Moving ${draggedFriend.id} (rank ${draggedFriend.rank}) to position of ${targetFriend.id} (rank ${targetRank})`);
      onRankChange(draggedFriend.id, targetRank);
    }
    setDraggedFriend(null);
  };

  const handleHoldStart = (friend: Friend) => {
    if (!onRemove) return;
    
    clearTimeout(holdTimer.current!);
    clearInterval(vibrateTimer.current!);
    
    setIsHolding(friend.id);
    
    holdTimer.current = setTimeout(() => {
      setShowRemoveButton(friend.id);
      
      // Trigger vibration if supported
      if (navigator.vibrate) {
        navigator.vibrate(200); // Initial vibration
      }
      
      // Start continuous vibration every 500ms
      vibrateTimer.current = setInterval(() => {
        if (navigator.vibrate) {
          navigator.vibrate(100);
        }
      }, 500);
    }, 800); // Hold for 800ms to show remove button
  };

  const handleHoldEnd = () => {
    clearTimeout(holdTimer.current!);
    clearInterval(vibrateTimer.current!);
    setIsHolding(null);
    
    // Stop vibration if it was running
    if (navigator.vibrate) {
      navigator.vibrate(0);
    }
  };

  const handleRemoveClick = (friendId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (onRemove) {
      onRemove(friendId);
    }
    setShowRemoveButton(null);
    setIsHolding(null);
    clearInterval(vibrateTimer.current!);
  };

  const handleAvatarClick = (friend: Friend, e: React.MouseEvent) => {
    e.stopPropagation();
    // Don't navigate if we're in holding/remove mode
    if (isHolding === friend.id || showRemoveButton === friend.id) {
      return;
    }
    setLocation(`/user/${friend.id}`);
  };

  // Graduated sizing per pyramid row:
  // Rows 1 & 2 stay large; downsizing begins at row 3 so rows 5-7 fit cleanly on mobile & desktop.
  const getRowStyle = (rowIndex: number) => {
    switch (rowIndex) {
      case 0:
        return {
          rowGap: "gap-0",
          ring: "p-2",
          avatar: "w-20 h-20 border-4",
          fallback: "text-lg",
          nameWrap: "mt-2.5",
          name: "text-sm max-w-[100px]",
          actionBtn: "w-8 h-8",
          actionIcon: "w-4 h-4",
        };
      case 1:
        return {
          rowGap: "gap-4 sm:gap-6",
          ring: "p-2",
          avatar: "w-20 h-20 border-4",
          fallback: "text-lg",
          nameWrap: "mt-2.5",
          name: "text-sm max-w-[100px]",
          actionBtn: "w-8 h-8",
          actionIcon: "w-4 h-4",
        };
      case 2:
        return {
          rowGap: "gap-3 sm:gap-4",
          ring: "p-1.5",
          avatar: "w-14 h-14 sm:w-16 sm:h-16 border-[3px]",
          fallback: "text-base",
          nameWrap: "mt-2",
          name: "text-xs sm:text-sm max-w-[74px] sm:max-w-[92px]",
          actionBtn: "w-7 h-7 sm:w-8 sm:h-8",
          actionIcon: "w-3.5 h-3.5 sm:w-4 sm:h-4",
        };
      case 3:
        return {
          rowGap: "gap-2 sm:gap-3.5",
          ring: "p-1 sm:p-1.5",
          avatar: "w-12 h-12 sm:w-14 sm:h-14 border-2 sm:border-[3px]",
          fallback: "text-sm sm:text-base",
          nameWrap: "mt-1.5",
          name: "text-[11px] sm:text-xs max-w-[60px] sm:max-w-[82px]",
          actionBtn: "w-7 h-7",
          actionIcon: "w-3.5 h-3.5",
        };
      case 4:
        return {
          rowGap: "gap-1.5 sm:gap-3",
          ring: "p-1",
          avatar: "w-10 h-10 sm:w-12 sm:h-12 border-2",
          fallback: "text-xs sm:text-sm",
          nameWrap: "mt-1.5",
          name: "text-[10px] sm:text-xs max-w-[50px] sm:max-w-[74px]",
          actionBtn: "w-6 h-6 sm:w-7 sm:h-7",
          actionIcon: "w-3 h-3 sm:w-3.5 sm:h-3.5",
        };
      case 5:
        return {
          rowGap: "gap-1 sm:gap-2.5",
          ring: "p-[3px] sm:p-1",
          avatar: "w-8 h-8 sm:w-11 sm:h-11 border-2",
          fallback: "text-[11px] sm:text-xs",
          nameWrap: "mt-1",
          name: "text-[9px] sm:text-[11px] max-w-[42px] sm:max-w-[66px]",
          actionBtn: "w-6 h-6",
          actionIcon: "w-3 h-3",
        };
      default:
        return {
          rowGap: "gap-1 sm:gap-2",
          ring: "p-[2px] sm:p-1",
          avatar: "w-7 h-7 sm:w-10 sm:h-10 border-2",
          fallback: "text-[10px] sm:text-xs",
          nameWrap: "mt-1",
          name: "text-[9px] sm:text-[11px] max-w-[36px] sm:max-w-[60px]",
          actionBtn: "w-6 h-6",
          actionIcon: "w-3 h-3",
        };
    }
  };

  const renderFriend = (friend: Friend, rowIndex: number) => {
    const rowStyle = getRowStyle(rowIndex);
    return (
      <div
        key={friend.id}
        draggable
        onDragStart={() => handleDragStart(friend)}
        onDragOver={handleDragOver}
        onDrop={() => handleDrop(friend)}
        className={cn(
          "relative group cursor-move transition-all duration-300 hover:scale-105 flex flex-col items-center min-w-0",
          draggedFriend?.id === friend.id && "opacity-50"
        )}
      >
        {/* Action buttons - appear on hover */}
        <div data-pyramid-controls className="absolute -top-2 -right-2 flex gap-1 z-20 opacity-0 group-hover:opacity-100 transition-opacity">
          {onVideoCall && (
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                onVideoCall([friend.id]);
              }}
              className={cn(rowStyle.actionBtn, "p-0 bg-red-600 hover:bg-red-700 text-white rounded-full shadow-lg")}
              data-testid={`button-video-call-${friend.id}`}
            >
              <Phone className={rowStyle.actionIcon} />
            </Button>
          )}
          {onMessage && (
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                onMessage(friend.id, getName(friend));
              }}
              className={cn(rowStyle.actionBtn, "p-0 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full shadow-lg")}
              data-testid={`button-message-${friend.id}`}
            >
              <MessageCircle className={rowStyle.actionIcon} />
            </Button>
          )}
        </div>

        {/* Remove button - appears on hold */}
        {showRemoveButton === friend.id && onRemove && (
          <div data-pyramid-controls className="absolute -top-2 -left-2 z-30">
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => handleRemoveClick(friend.id, e)}
              className={cn(rowStyle.actionBtn, "p-0 bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-full shadow-lg animate-in zoom-in-95 duration-200")}
              data-testid={`button-remove-${friend.id}`}
            >
              <X className={rowStyle.actionIcon} />
            </Button>
          </div>
        )}

        <div 
          className={cn(
            rowStyle.ring,
            "rounded-full bg-gradient-to-r from-primary to-secondary cursor-pointer shadow-lg hover:shadow-xl transition-all duration-200",
            isHolding === friend.id && "animate-pulse scale-110",
            showRemoveButton === friend.id && "animate-bounce"
          )}
          onClick={(e) => handleAvatarClick(friend, e)}
          onMouseDown={() => handleHoldStart(friend)}
          onMouseUp={handleHoldEnd}
          onMouseLeave={handleHoldEnd}
          onTouchStart={() => handleHoldStart(friend)}
          onTouchEnd={handleHoldEnd}
          data-testid={`friend-avatar-${friend.id}`}
        >
          <Avatar className={cn(rowStyle.avatar, "border-background")}>
            <AvatarImage src={resolveAssetUrl(friend.profileImageUrl)} />
            <AvatarFallback className={cn("bg-muted text-muted-foreground font-bold", rowStyle.fallback)}>
              {getInitials(friend)}
            </AvatarFallback>
          </Avatar>
        </div>
        <div className={cn("text-center", rowStyle.nameWrap)}>
          <p data-pyramid-name className={cn("font-medium text-foreground truncate", rowStyle.name)}>
            {getName(friend)}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div ref={ref} data-pyramid-capture-root className="bg-card border border-border rounded-xl p-3 sm:p-6 space-y-5 sm:space-y-6">
      <div data-pyramid-header className="text-center">
        <h3 data-pyramid-title className="text-xl font-bold text-primary mb-2">
          {kliqLeftEmoji} {kliqName || uiText("My Kliq")} {kliqRightEmoji}
        </h3>
        <p className="text-muted-foreground text-sm mb-4">
          {uiText("Your friendship pyramid")}
        </p>
        <Badge data-pyramid-count variant="outline" className="border-primary text-primary">
          {uiText("{{length}}/{{maxFriends}} Friends", { "length": friends.length, "maxFriends": maxFriends })}</Badge>
      </div>

      {/* Pyramid Layout */}
      <div className="space-y-4 sm:space-y-5">
        {pyramidRows.map((rowFriends, rowIndex) => (
          <div key={rowIndex} className="flex justify-center w-full">
            <div data-pyramid-row className={cn(
              "flex justify-center items-end",
              getRowStyle(rowIndex).rowGap
            )}>
              {rowFriends.map((friend) => renderFriend(friend, rowIndex))}
            </div>
          </div>
        ))}
      </div>

      {/* Bottom section with invite and close kliq buttons */}
      <div data-pyramid-controls className="flex justify-between items-center mt-6">
        {/* Spacer for layout */}
        <div />
        
        {/* Right side buttons */}
        <div className="flex gap-2">
          {/* Join Kliq Button */}
          {onJoinKliq && (
            <Button 
              variant="outline" 
              size="sm"
              onClick={onJoinKliq}
              className="border-blue-600 text-blue-600 hover:bg-blue-600 hover:text-white"
              data-testid="button-join-kliq"
            >
              <Users className="w-4 h-4 mr-2" />
              {uiText("Join Kliq")}
            </Button>
          )}
          
          {/* Open/Close Kliq Button (only show if user has friends) */}
          {friends.length > 0 && onCloseKliq && (
            <Button 
              variant={kliqClosed ? "default" : "outline"} 
              size="sm"
              onClick={onCloseKliq}
              disabled={isClosingKliq}
              className={kliqClosed 
                ? "bg-green-700 hover:bg-green-800 text-white" 
                : "border-orange-700 text-orange-700 hover:bg-orange-700 hover:text-white"
              }
              data-testid="button-open-close-kliq"
            >
              {kliqClosed ? (
                <>
                  <Users className="w-4 h-4 mr-2" />
                  {isClosingKliq ? uiText("Opening...") : uiText("Open Kliq")}
                </>
              ) : (
                <>
                  <X className="w-4 h-4 mr-2" />
                  {isClosingKliq ? uiText("Closing...") : uiText("Close Kliq")}
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
});