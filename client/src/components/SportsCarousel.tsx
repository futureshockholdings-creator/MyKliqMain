import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SportsUpdateCard } from "./SportsUpdateCard";
import { cn } from "@/lib/utils";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";

const MOBILE_TICKER_MAX_WIDTH = 1023;
// Slow, comfortable reading pace in pixels per second (~12s per 280px card)
const TICKER_SPEED_PX_PER_SEC = 24;

interface LeaderboardEntry {
  position: number;
  name: string;
  score?: string;
}

interface GameLeader {
  label: string;
  player: string;
  value: string;
  teamAbbr?: string;
}

interface TeamSportsUpdate {
  type: 'team';
  id: string;
  eventId?: string;
  sport: string;
  homeTeamName: string;
  homeTeamAbbr?: string | null;
  homeTeamRecord?: string | null;
  awayTeamName: string;
  awayTeamAbbr?: string | null;
  awayTeamRecord?: string | null;
  homeTeamScore: number | null;
  awayTeamScore: number | null;
  homeLinescores?: string[];
  awayLinescores?: string[];
  homeHits?: number | null;
  awayHits?: number | null;
  homeErrors?: number | null;
  awayErrors?: number | null;
  status: string;
  statusDetail: string;
  homeTeamLogo?: string;
  awayTeamLogo?: string;
  eventDate?: string;
  venue?: string | null;
  broadcast?: string | null;
  leaders?: GameLeader[];
}

interface IndividualSportsUpdate {
  type: 'individual';
  id: string;
  eventId: string;
  sport: string;
  sportName: string;
  sportIcon: string;
  eventName: string;
  eventDate: string;
  status: 'scheduled' | 'in_progress' | 'final';
  statusDetail: string;
  venue: string | null;
  topFive: LeaderboardEntry[];
}

type SportsUpdate = TeamSportsUpdate | IndividualSportsUpdate;

interface SportsCarouselProps {
  updates: SportsUpdate[];
}

function getGamePriority(update: SportsUpdate): number {
  if (update.type === 'individual') {
    if (update.status === 'in_progress') return 0;
    if (update.status === 'final') return 2;
    return 1;
  }
  
  const lowerStatus = update.status.toLowerCase();
  if (lowerStatus.includes('in progress') || lowerStatus.includes('live')) {
    return 0;
  }
  if (lowerStatus.includes('final')) {
    return 2;
  }
  return 1;
}

function sortSportsUpdates(updates: SportsUpdate[]): SportsUpdate[] {
  return [...updates].sort((a, b) => {
    const priorityA = getGamePriority(a);
    const priorityB = getGamePriority(b);
    if (priorityA !== priorityB) {
      return priorityA - priorityB;
    }
    const dateA = a.eventDate ? new Date(a.eventDate).getTime() : 0;
    const dateB = b.eventDate ? new Date(b.eventDate).getTime() : 0;
    return dateA - dateB;
  });
}

function getStatusCounts(updates: SportsUpdate[]) {
  let live = 0;
  let scheduled = 0;
  let final = 0;
  
  updates.forEach(update => {
    const priority = getGamePriority(update);
    if (priority === 0) live++;
    else if (priority === 1) scheduled++;
    else final++;
  });
  
  return { live, scheduled, final };
}

export function SportsCarousel({ updates }: SportsCarouselProps) {
  useUiLanguage();
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const positionRef = useRef(0);
  const inViewRef = useRef(true);

  const [isMobileTickerViewport, setIsMobileTickerViewport] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth <= MOBILE_TICKER_MAX_WIDTH;
  });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    const mobileMql = window.matchMedia(`(max-width: ${MOBILE_TICKER_MAX_WIDTH}px)`);
    const motionMql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setIsMobileTickerViewport(mobileMql.matches);
      setPrefersReducedMotion(motionMql.matches);
    };
    update();
    mobileMql.addEventListener("change", update);
    motionMql.addEventListener("change", update);
    return () => {
      mobileMql.removeEventListener("change", update);
      motionMql.removeEventListener("change", update);
    };
  }, []);

  const hasUpdates = Boolean(updates && updates.length > 0);
  const sortedUpdates = hasUpdates ? sortSportsUpdates(updates) : [];
  const isTickerActive =
    hasUpdates &&
    isMobileTickerViewport &&
    !prefersReducedMotion &&
    sortedUpdates.length > 1;

  // Pause ticker automatically when scrolled off-screen to save mobile battery
  useEffect(() => {
    const el = containerRef.current;
    if (!isTickerActive || !el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) inViewRef.current = entry.isIntersecting;
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isTickerActive]);

  // Smooth, sub-pixel continuous right-to-left ticker loop on mobile
  useEffect(() => {
    if (!isTickerActive) return;
    const el = scrollRef.current;
    if (!el) return;

    positionRef.current = el.scrollLeft;
    let frameId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(now - lastTime, 100);
      lastTime = now;

      if (!pausedRef.current && inViewRef.current && !document.hidden) {
        const halfWidth = el.scrollWidth / 2;
        if (halfWidth > 0) {
          positionRef.current += (TICKER_SPEED_PX_PER_SEC * dt) / 1000;
          if (positionRef.current >= halfWidth) {
            positionRef.current -= halfWidth;
          }
          el.scrollLeft = positionRef.current;
        }
      }
      frameId = requestAnimationFrame(step);
    };

    frameId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frameId);
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
    };
  }, [isTickerActive, sortedUpdates.length]);

  const handleInteractionStart = () => {
    if (!isTickerActive) return;
    pausedRef.current = true;
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  };

  const handleInteractionEnd = () => {
    if (!isTickerActive) return;
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = setTimeout(() => {
      const el = scrollRef.current;
      if (el) {
        const halfWidth = el.scrollWidth / 2;
        positionRef.current = halfWidth > 0 ? el.scrollLeft % halfWidth : el.scrollLeft;
      }
      pausedRef.current = false;
      resumeTimerRef.current = null;
    }, 2500);
  };

  if (!hasUpdates) {
    return null;
  }

  const { live, scheduled, final } = getStatusCounts(updates);
  const renderedUpdates = isTickerActive
    ? [...sortedUpdates, ...sortedUpdates]
    : sortedUpdates;
  
  const scroll = (direction: 'left' | 'right') => {
    if (!scrollRef.current) return;
    const scrollAmount = 300;
    scrollRef.current.scrollBy({
      left: direction === 'left' ? -scrollAmount : scrollAmount,
      behavior: 'smooth'
    });
  };
  
  return (
    <div ref={containerRef} className="mb-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-2 px-1">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-emerald-500" />
          <span className="font-semibold text-sm text-gray-900 dark:text-white">
            {uiText("Sports Updates")}
          </span>
          <div className="flex items-center gap-1.5 ml-2">
            {live > 0 && (
              <span className="text-xs bg-red-600 text-white px-1.5 py-0.5 rounded-full font-medium animate-pulse">
                {uiText("{{live}} Live", { "live": live })}</span>
            )}
            {scheduled > 0 && (
              <span className="text-xs bg-blue-600 text-white px-1.5 py-0.5 rounded-full font-medium">
                {uiText("{{scheduled}} Upcoming", { "scheduled": scheduled })}</span>
            )}
            {final > 0 && (
              <span className="text-xs bg-gray-500 text-white px-1.5 py-0.5 rounded-full font-medium">
                {uiText("{{final}} Final", { "final": final })}</span>
            )}
          </div>
        </div>
        
        {/* Scroll buttons - hidden on mobile, visible on larger screens */}
        <div className="hidden sm:flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => scroll('left')}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => scroll('right')}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      
      {/* Carousel */}
      <div
        ref={scrollRef}
        onTouchStart={handleInteractionStart}
        onTouchEnd={handleInteractionEnd}
        onTouchCancel={handleInteractionEnd}
        onPointerDown={handleInteractionStart}
        onPointerUp={handleInteractionEnd}
        className={cn(
          "flex gap-3 overflow-x-auto scrollbar-hide pb-2",
          !isTickerActive && "snap-x snap-mandatory",
          "-mx-2 px-2"
        )}
        style={{
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
        }}
      >
        {renderedUpdates.map((update, idx) => {
          const baseKey =
            update.type === 'individual' ? update.eventId : (update.eventId || update.id);
          return (
            <div
              key={isTickerActive ? `${baseKey}-${idx}` : baseKey}
              className={cn(
                "flex-shrink-0 w-[280px] sm:w-[320px]",
                !isTickerActive && "snap-start"
              )}
            >
              <SportsUpdateCard update={update} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
