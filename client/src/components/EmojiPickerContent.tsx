import { Button } from "@/components/ui/button";

const emojiCategories = [
  {
    id: "smileys",
    label: "Smileys & Feelings",
    icon: "😀",
    emojis: ["😀", "😊", "😂", "😍", "😎", "🤔", "😴", "🥳", "🙄", "😒", "😤", "😠", "😢", "😭"],
  },
  {
    id: "seasonal",
    label: "Holidays & Seasons",
    icon: "🎄",
    emojis: ["🎄", "🎅", "🤶", "🎁", "❄️", "☃️", "🔔", "🎆", "🎇", "🕛", "🦃", "🍂", "🍁", "🎃", "👻", "🦇", "🕷️", "💀", "🧙‍♀️", "🐰", "🥚", "🐣", "🌷", "🌸", "🌺", "🌱", "🍀", "☘️", "👒"],
  },
  {
    id: "sports",
    label: "Sports & Fitness",
    icon: "🏀",
    emojis: ["⚽", "🏀", "🏈", "⚾", "🎾", "🏐", "🏓", "🏸", "🏋️", "🏊", "🏃", "🚴", "🚴‍♂️", "🚴‍♀️", "🚵‍♂️", "🚵‍♀️", "🤸‍♀️", "🤸‍♂️", "📣", "🏹", "🎯", "🏟️", "🏁"],
  },
  {
    id: "gestures",
    label: "Hands & Reactions",
    icon: "👍",
    emojis: ["👍", "👎", "👏", "🙌", "🤦", "💯", "🔥", "✨", "💥", "⚡"],
  },
  {
    id: "hearts",
    label: "Hearts & Love",
    icon: "❤️",
    emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "💕", "💖", "💘", "💝", "💌", "🌹", "💐"],
  },
  {
    id: "celebrations",
    label: "Celebrations & Achievements",
    icon: "🎉",
    emojis: ["🎉", "🎊", "🎈", "🎂", "🧁", "🍾", "🥂", "💍", "👰", "🤵", "🏆", "🥇", "🥈", "🥉", "🎖️", "🏅", "👑", "💎", "🪙"],
  },
  {
    id: "nature",
    label: "Nature & Animals",
    icon: "🌲",
    emojis: ["🌲", "🌿", "🍃", "🌈", "🌙", "🌞", "⭐", "🌟", "💫", "🌊", "🦌", "🐻", "🦆", "🐺", "🐠", "🦅"],
  },
  {
    id: "outdoors",
    label: "Outdoors & Travel",
    icon: "🏕️",
    emojis: ["🏕️", "⛰️", "🏔️", "🏞️", "🏖️", "🥾", "🎒", "🧭", "🎣", "🪓", "🔫", "🚲", "🛴", "⛵", "🚤", "🛥️", "🚢", "⚓", "📍", "🏠", "🗽"],
  },
  {
    id: "entertainment",
    label: "Gaming, Music & Arts",
    icon: "🎮",
    emojis: ["🎮", "🕹️", "👾", "🎭", "💃", "🎵", "📸"],
  },
  {
    id: "food",
    label: "Food & Drinks",
    icon: "🍕",
    emojis: ["🍕", "☕", "🥧", "🌽", "🍬", "🍭", "🍺"],
  },
  {
    id: "faith",
    label: "Faith & Remembrance",
    icon: "🙏",
    emojis: ["🙏", "🤲", "✝️", "🕊️", "☮️", "💒", "🕯️", "⚰️", "🪦"],
  },
  {
    id: "symbols",
    label: "Flags & Symbols",
    icon: "🏳️‍🌈",
    emojis: ["🇺🇸", "🇮🇪", "🏳️‍🌈", "🏳️‍⚧️", "🔴", "⚪", "🔵", "❌", "🚫"],
  },
];

// Category boundaries organize the icons without adding labels or controls
// to the existing visual picker.
const orderedEmojis = emojiCategories.flatMap(category => category.emojis);

interface EmojiPickerContentProps {
  onSelect: (emoji: string) => void;
  testIdPrefix: string;
}

export function EmojiPickerContent({ onSelect, testIdPrefix }: EmojiPickerContentProps) {
  return (
    <div className="max-h-[50dvh] overflow-y-auto">
      <div className="grid grid-cols-5 gap-1 p-2 sm:grid-cols-7">
        {orderedEmojis.map((emoji, index) => (
          <Button
            key={emoji}
            type="button"
            variant="ghost"
            size="sm"
            className="h-11 w-full min-w-0 p-0 text-xl hover:bg-accent emoji-large"
            onClick={() => onSelect(emoji)}
            data-testid={`${testIdPrefix}-${index}`}
          >
            {emoji}
          </Button>
        ))}
      </div>
    </div>
  );
}
