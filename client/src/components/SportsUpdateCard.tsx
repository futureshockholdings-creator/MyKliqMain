import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Zap, Trophy, MapPin, Tv } from "lucide-react";
import { cn } from "@/lib/utils";
import { uiText, useUiLanguage } from "@/i18n/interfaceText";
import { formatNativeDate } from "@/i18n/formatting";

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

interface SportsUpdateCardProps {
  update: SportsUpdate;
}

function getPositionStyle(position: number) {
  if (position === 1) return 'bg-amber-400 text-black';
  if (position === 2) return 'bg-gray-300 text-gray-900';
  if (position === 3) return 'bg-amber-700 text-white';
  return 'bg-gray-200 text-gray-800';
}

export function SportsUpdateCard({ update }: SportsUpdateCardProps) {
  if (update.type === 'individual') {
    return <IndividualSportCardContent update={update} />;
  }
  return <TeamSportCardContent update={update} />;
}

function IndividualSportCardContent({ update }: { update: IndividualSportsUpdate }) {
  useUiLanguage();
  const isLive = update.status === 'in_progress';
  const isFinal = update.status === 'final';

  return (
    <Card className="bg-gradient-to-r from-emerald-500/10 via-blue-500/10 to-purple-500/10 border-emerald-500/30 overflow-hidden h-full" data-testid={`card-sports-update-${update.id}`}>
      <CardContent className="p-3 sm:p-4">
        {/* Header with sport type and status */}
        <div className="flex items-center justify-between mb-2 sm:mb-3">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="text-base sm:text-lg">{update.sportIcon}</span>
            <span className="text-xs sm:text-sm font-semibold text-emerald-700 uppercase tracking-wide" data-testid="text-sport-type">
              {update.sportName}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isLive && (
              <Badge variant="destructive" className="animate-pulse text-xs px-2 py-0.5" data-testid="badge-status-live">
                {uiText("LIVE")}
              </Badge>
            )}
            {isFinal && (
              <Badge variant="secondary" className="text-xs px-2 py-0.5" data-testid="badge-status-final">
                {uiText("Final")}
              </Badge>
            )}
            {!isLive && !isFinal && update.statusDetail && (
              <span className="text-xs text-gray-500">{update.statusDetail}</span>
            )}
          </div>
        </div>

        {/* Event Name */}
        <div className="bg-white rounded-lg p-2 sm:p-3">
          <h3 className="font-semibold text-sm sm:text-base text-gray-900 mb-2 line-clamp-2">
            {update.eventName}
          </h3>

          {/* Status Detail for live */}
          {isLive && update.statusDetail && (
            <div className="text-xs text-emerald-600 font-medium mb-2">
              {update.statusDetail}
            </div>
          )}

          {/* Top 5 Leaderboard */}
          {update.topFive.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 mb-1">
                <Trophy className="w-3 h-3 text-amber-500" />
                <span className="text-xs font-medium text-gray-500">{uiText("Top 5")}</span>
              </div>
              {update.topFive.map((entry) => (
                <div
                  key={`${entry.position}-${entry.name}`}
                  className="flex items-center gap-2 py-0.5"
                >
                  <span className={cn(
                    "w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0",
                    getPositionStyle(entry.position)
                  )}>
                    {entry.position}
                  </span>
                  <span className="text-xs text-gray-700 flex-1 truncate">
                    {entry.name}
                  </span>
                  {entry.score && (
                    <span className="text-xs text-gray-500 font-medium">
                      {entry.score}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {update.topFive.length === 0 && (
            <div className="text-xs text-gray-600 italic">
              {uiText("Leaderboard not yet available")}
            </div>
          )}
        </div>

        {/* Event date for final events */}
        {isFinal && update.eventDate && (
          <div className="mt-2 text-center text-xs text-gray-500 dark:text-gray-400">
            {formatNativeDate(update.eventDate, { weekday: "short", month: "short", day: "numeric" })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function getPeriodHeaders(sport: string, count: number): string[] {
  const s = sport.toLowerCase();
  if (s === 'nhl' || s.includes('hockey')) {
    return Array.from({ length: count }, (_, i) => (i < 3 ? `P${i + 1}` : i === 3 ? 'OT' : `OT${i - 2}`));
  }
  if (s === 'cbb' || s === 'wcbb' || s.includes('college basketball')) {
    return Array.from({ length: count }, (_, i) => (i < 2 ? `H${i + 1}` : i === 2 ? 'OT' : `OT${i - 1}`));
  }
  return Array.from({ length: count }, (_, i) => (i < 4 ? `Q${i + 1}` : i === 4 ? 'OT' : `OT${i - 3}`));
}

function TeamSportCardContent({ update }: { update: TeamSportsUpdate }) {
  useUiLanguage();
  const isLive = update.status.toLowerCase().includes('in progress') || 
                 update.status.toLowerCase().includes('in_progress') ||
                 update.status.toLowerCase().includes('live');
  const isFinal = update.status.toLowerCase().includes('final');
  const isScheduled = !isLive && !isFinal;
  
  const awayWinning = (update.awayTeamScore ?? 0) > (update.homeTeamScore ?? 0);
  const homeWinning = (update.homeTeamScore ?? 0) > (update.awayTeamScore ?? 0);

  const sportLower = update.sport.toLowerCase();
  const isBaseball = sportLower === 'mlb' || sportLower.includes('baseball');
  const hasQuarterLinescores =
    !isBaseball &&
    !isScheduled &&
    Array.isArray(update.awayLinescores) &&
    Array.isArray(update.homeLinescores) &&
    Math.max(update.awayLinescores.length, update.homeLinescores.length) > 0;
  const periodCount = hasQuarterLinescores
    ? Math.min(5, Math.max(update.awayLinescores!.length, update.homeLinescores!.length))
    : 0;
  const periodHeaders = hasQuarterLinescores ? getPeriodHeaders(update.sport, periodCount) : [];
  const hasBaseballRHE =
    isBaseball &&
    !isScheduled &&
    (update.awayHits !== null && update.awayHits !== undefined ||
      update.homeHits !== null && update.homeHits !== undefined);

  const leaders = Array.isArray(update.leaders) ? update.leaders.slice(0, 3) : [];
  const awayShort = update.awayTeamAbbr || update.awayTeamName.split(' ').pop() || 'AWY';
  const homeShort = update.homeTeamAbbr || update.homeTeamName.split(' ').pop() || 'HME';
  
  return (
    <Card className="bg-gradient-to-r from-emerald-500/10 via-blue-500/10 to-purple-500/10 border-emerald-500/30 overflow-hidden h-full" data-testid={`card-sports-update-${update.id}`}>
      <CardContent className="p-3 sm:p-4 flex flex-col h-full">
        {/* Header with sport type and status */}
        <div className="flex items-center justify-between mb-2 sm:mb-3">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Zap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500" />
            <span className="text-xs sm:text-sm font-semibold text-emerald-700 uppercase tracking-wide" data-testid="text-sport-type">
              {update.sport}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isLive && (
              <Badge variant="destructive" className="animate-pulse text-xs px-2 py-0.5" data-testid="badge-status-live">
                {uiText("LIVE")}
              </Badge>
            )}
            {isFinal && (
              <Badge variant="secondary" className="text-xs px-2 py-0.5" data-testid="badge-status-final">
                {uiText("Final")}
              </Badge>
            )}
            {isScheduled && update.statusDetail && (
              <span className="text-xs text-gray-600 font-medium">{update.statusDetail}</span>
            )}
          </div>
        </div>

        {/* Scoreboard + Stats Layout */}
        <div className="bg-white rounded-lg p-2 sm:p-3 space-y-1.5 sm:space-y-2 flex-1 flex flex-col justify-between">
          <div className="space-y-1">
            {/* Away Team Row */}
            <div className={cn(
              "flex items-center gap-2 sm:gap-2.5 py-1 px-2 rounded-md transition-colors",
              awayWinning && isFinal && "bg-emerald-50"
            )}>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                {update.awayTeamLogo ? (
                  <img 
                    src={update.awayTeamLogo} 
                    alt={update.awayTeamName}
                    className="w-7 h-7 sm:w-8 sm:h-8 object-contain flex-shrink-0"
                    data-testid="img-away-team-logo"
                  />
                ) : (
                  <div className="w-7 h-7 sm:w-8 sm:h-8 bg-gray-200 rounded-full flex-shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className={cn(
                    "font-semibold text-xs sm:text-sm truncate leading-tight",
                    awayWinning ? "text-gray-900" : "text-gray-700"
                  )} data-testid="text-away-team-name">
                    {update.awayTeamName}
                  </div>
                  {update.awayTeamRecord && (
                    <div className="text-[11px] text-gray-500 leading-tight">
                      {update.awayTeamRecord}
                    </div>
                  )}
                </div>
              </div>
              <div className={cn(
                "text-lg sm:text-xl font-bold tabular-nums min-w-[2rem] text-right",
                awayWinning ? "text-emerald-700" : "text-gray-600"
              )} data-testid="text-away-team-score">
                {update.awayTeamScore ?? '-'}
              </div>
            </div>

            {/* Home Team Row */}
            <div className={cn(
              "flex items-center gap-2 sm:gap-2.5 py-1 px-2 rounded-md transition-colors",
              homeWinning && isFinal && "bg-emerald-50"
            )}>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                {update.homeTeamLogo ? (
                  <img 
                    src={update.homeTeamLogo} 
                    alt={update.homeTeamName}
                    className="w-7 h-7 sm:w-8 sm:h-8 object-contain flex-shrink-0"
                    data-testid="img-home-team-logo"
                  />
                ) : (
                  <div className="w-7 h-7 sm:w-8 sm:h-8 bg-gray-200 rounded-full flex-shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className={cn(
                    "font-semibold text-xs sm:text-sm truncate leading-tight",
                    homeWinning ? "text-gray-900" : "text-gray-700"
                  )} data-testid="text-home-team-name">
                    {update.homeTeamName}
                  </div>
                  {update.homeTeamRecord && (
                    <div className="text-[11px] text-gray-500 leading-tight">
                      {update.homeTeamRecord}
                    </div>
                  )}
                </div>
              </div>
              <div className={cn(
                "text-lg sm:text-xl font-bold tabular-nums min-w-[2rem] text-right",
                homeWinning ? "text-emerald-700" : "text-gray-600"
              )} data-testid="text-home-team-score">
                {update.homeTeamScore ?? '-'}
              </div>
            </div>
          </div>

          {/* Period / Quarter Linescore Breakdown (NBA, NFL, NHL, College) */}
          {hasQuarterLinescores && (
            <div className="border-t border-gray-200 pt-1.5">
              <div className="grid text-[11px] tabular-nums text-gray-600" style={{ gridTemplateColumns: `2.8rem repeat(${periodCount}, minmax(0, 1fr)) 1.8rem` }}>
                <span className="font-semibold text-gray-500"></span>
                {periodHeaders.map((h) => (
                  <span key={h} className="text-center font-semibold text-gray-500">{h}</span>
                ))}
                <span className="text-right font-bold text-gray-700">T</span>

                <span className="font-semibold text-gray-800 truncate">{awayShort}</span>
                {Array.from({ length: periodCount }, (_, idx) => (
                  <span key={`a-${idx}`} className="text-center text-gray-700">
                    {update.awayLinescores?.[idx] ?? '-'}
                  </span>
                ))}
                <span className="text-right font-bold text-gray-900">{update.awayTeamScore ?? '-'}</span>

                <span className="font-semibold text-gray-800 truncate">{homeShort}</span>
                {Array.from({ length: periodCount }, (_, idx) => (
                  <span key={`h-${idx}`} className="text-center text-gray-700">
                    {update.homeLinescores?.[idx] ?? '-'}
                  </span>
                ))}
                <span className="text-right font-bold text-gray-900">{update.homeTeamScore ?? '-'}</span>
              </div>
            </div>
          )}

          {/* Baseball R / H / E Box */}
          {hasBaseballRHE && (
            <div className="border-t border-gray-200 pt-1.5">
              <div className="grid grid-cols-4 text-[11px] tabular-nums text-gray-600">
                <span className="font-semibold text-gray-500"></span>
                <span className="text-center font-semibold text-gray-500">R</span>
                <span className="text-center font-semibold text-gray-500">H</span>
                <span className="text-center font-semibold text-gray-500">E</span>

                <span className="font-semibold text-gray-800 truncate">{awayShort}</span>
                <span className="text-center font-bold text-gray-900">{update.awayTeamScore ?? '-'}</span>
                <span className="text-center text-gray-700">{update.awayHits ?? '-'}</span>
                <span className="text-center text-gray-700">{update.awayErrors ?? '-'}</span>

                <span className="font-semibold text-gray-800 truncate">{homeShort}</span>
                <span className="text-center font-bold text-gray-900">{update.homeTeamScore ?? '-'}</span>
                <span className="text-center text-gray-700">{update.homeHits ?? '-'}</span>
                <span className="text-center text-gray-700">{update.homeErrors ?? '-'}</span>
              </div>
            </div>
          )}

          {/* Top Game Leaders */}
          {leaders.length > 0 && (
            <div className="border-t border-gray-200 pt-1.5 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                {uiText("Game Leaders")}
              </div>
              {leaders.map((leader, idx) => (
                <div
                  key={`${leader.label}-${leader.player}-${idx}`}
                  className="flex items-center justify-between gap-1.5 text-[11px]"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-800 font-bold text-[10px] flex-shrink-0">
                      {leader.label}
                    </span>
                    <span className="text-gray-800 font-medium truncate">
                      {leader.player}
                      {leader.teamAbbr ? ` (${leader.teamAbbr})` : ''}
                    </span>
                  </div>
                  <span className="text-gray-900 font-semibold tabular-nums flex-shrink-0 max-w-[46%] truncate text-right">
                    {leader.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Matchup Details (Venue & Broadcast) for upcoming games or when no leaders are listed */}
          {(isScheduled || leaders.length === 0) && (update.venue || update.broadcast) && (
            <div className="border-t border-gray-200 pt-1.5 space-y-1 text-[11px] text-gray-600">
              {update.venue && (
                <div className="flex items-center gap-1.5 truncate">
                  <MapPin className="w-3 h-3 text-gray-500 flex-shrink-0" />
                  <span className="truncate">{update.venue}</span>
                </div>
              )}
              {update.broadcast && (
                <div className="flex items-center gap-1.5 truncate">
                  <Tv className="w-3 h-3 text-gray-500 flex-shrink-0" />
                  <span className="truncate font-medium text-gray-700">{update.broadcast}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Status Detail for live games, date for final games */}
        {isLive && update.statusDetail && (
          <div className="mt-2 text-center text-xs text-gray-600 font-medium" data-testid="text-status-detail">
            {update.statusDetail}
          </div>
        )}
        {isFinal && update.eventDate && (
          <div className="mt-2 text-center text-xs text-gray-600" data-testid="text-game-date">
            {formatNativeDate(update.eventDate, { weekday: "short", month: "short", day: "numeric" })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
