/** Emoji come from the phone's own font and are added as text layers, so they work offline and stay sharp at any size. */
export type EmojiGroup = 'faces' | 'hands' | 'love' | 'party' | 'nature' | 'food' | 'things';

const LISTS: Record<EmojiGroup, string> = {
  faces:
    '😀 grin|😂 joy tears laugh|🤣 rolling laugh|😊 smile blush|😍 heart eyes love|🥰 love hearts|😘 kiss|😎 cool sunglasses|🤩 star eyes wow|🥳 party|😏 smirk|😴 sleep|🥺 plead puppy|😭 cry sob|😢 sad tear|😡 angry|🤬 swear angry|😱 scream shock|😳 flushed|🤔 think|🤫 quiet shush|🙄 eye roll|😬 grimace|🤯 mind blown|🥶 cold|🥵 hot|🤡 clown|👻 ghost|💀 skull dead|👽 alien|🤖 robot|😈 devil',
  hands:
    '👍 thumbs up like|👎 thumbs down|👏 clap|🙌 raised hands|🙏 pray thanks|👌 ok|✌️ peace victory|🤞 luck fingers|🤟 love you|🤘 rock|👋 wave hello bye|👊 fist punch|💪 strong muscle|👉 point right|👈 point left|👇 point down|👆 point up|🫶 heart hands|🤝 handshake|✍️ write',
  love:
    '❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|💔 broken heart|💕 two hearts|💖 sparkle heart|💘 arrow heart|💯 hundred|💋 kiss lips|💍 ring|🌹 rose|💐 flowers',
  party:
    '🎉 party popper|🎊 confetti|🎂 birthday cake|🎁 gift present|🎈 balloon|🎄 christmas tree|🎃 halloween pumpkin|🎆 fireworks|✨ sparkles|⭐ star|🌟 glowing star|💫 dizzy star|🔥 fire hot|💥 boom explosion|🎵 music note|🎶 music notes|🏆 trophy win|🥇 gold medal|🎮 game controller|🎬 film clapper|🎤 microphone|🎧 headphones|🎸 guitar|👑 crown',
  nature:
    '🐶 dog|🐱 cat|🐼 panda|🐻 bear|🦊 fox|🐰 rabbit|🐸 frog|🐵 monkey|🦁 lion|🐯 tiger|🐷 pig|🦄 unicorn|🐝 bee|🦋 butterfly|🐢 turtle|🐬 dolphin|🌸 cherry blossom|🌻 sunflower|🌴 palm tree|🍀 clover luck|🌈 rainbow|☀️ sun|🌙 moon|⛄ snowman|❄️ snowflake|⚡ lightning|💧 drop water|🌊 wave sea|🌍 earth globe',
  food:
    '🍎 apple|🍓 strawberry|🍉 watermelon|🍌 banana|🥑 avocado|🌶️ chilli spicy|🍔 burger|🍟 fries|🍕 pizza|🌮 taco|🍣 sushi|🍜 noodles ramen|🍚 rice|🍗 chicken|🍩 doughnut|🍪 cookie|🍦 ice cream|🍫 chocolate|🍿 popcorn|☕ coffee|🧋 bubble tea|🥤 drink cup|🍹 cocktail',
  things:
    '📍 pin place|📌 pushpin|🚀 rocket|✈️ plane|🚗 car|🚲 bicycle|🏠 house|📱 phone|💻 laptop|📷 camera|💡 idea bulb|⏰ alarm clock|💰 money bag|💸 money fly|🛒 shopping cart|📚 books|✅ tick done|❌ cross wrong|❗ exclamation|❓ question|⚠️ warning|🔔 bell|🔊 loud sound|💬 speech bubble|💤 sleep zzz|🆕 new|🔝 top|⬇️ down arrow|➡️ right arrow|🏁 finish flag|⚽ football|🏀 basketball',
};

export type Emoji = { char: string; name: string; group: EmojiGroup };

export const EMOJI: Emoji[] = (Object.keys(LISTS) as EmojiGroup[]).flatMap((group) =>
  LISTS[group].split('|').map((entry) => {
    const cut = entry.indexOf(' ');
    return { char: entry.slice(0, cut), name: entry.slice(cut + 1), group };
  }),
);
