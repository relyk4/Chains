// Emoji (#863, decision 244): what people type, drawn by the device's own emoji font. The list the picker and the
// `:name` suggestions show, what counts as one emoji (a reaction is exactly one, listed here or not), and which messages
// are only emoji. Pure: the server and the page both use it.

export interface Emoji { e: string; name: string; words: string }
export interface EmojiGroup { name: string; list: readonly Emoji[] }

/** One a line: the emoji, its name, then after a colon more words that find it. */
const group = (name: string, lines: string): EmojiGroup => ({ name, list: lines.trim().split('\n').map(l => {
  const at = l.indexOf(' '), [n = '', words = ''] = l.slice(at + 1).split(': ');
  return { e: l.slice(0, at), name: n, words };
}) });

export const EMOJI: readonly EmojiGroup[] = [
  group('Smileys', `
😀 grinning face: happy smile
😃 smiling face: happy open mouth
😄 beaming face: happy laugh eyes
😁 grin: happy teeth
😆 laughing: haha squint lol
😅 sweat smile: relief phew nervous
😂 tears of joy: laugh lol haha funny
🤣 rolling on the floor: laugh rofl lol
🙂 slight smile: ok fine
🙃 upside down: silly irony sarcasm
😉 wink: joke flirt
😊 blush: happy smile warm
😇 halo: angel innocent
🥰 smiling with hearts: love adore
😍 heart eyes: love crush
🤩 star struck: wow amazing excited
😘 blowing a kiss: love
😋 yum: tasty delicious tongue
😛 tongue out: playful
😜 winking tongue: joke crazy
🤪 zany face: crazy silly goofy
🤗 hug: hugging thanks
🤭 oops: giggle hand over mouth
🤫 shush: quiet secret
🤔 thinking: hmm wonder consider
🤐 zipper mouth: secret quiet
🤨 raised eyebrow: doubt suspicious
😐 neutral face: meh
😑 expressionless: blank meh
😶 no mouth: silent speechless
😏 smirk: smug
😒 unamused: annoyed meh
🙄 rolling eyes: annoyed whatever
😬 grimace: awkward eek
😌 relieved: calm peace
😔 pensive: sad thoughtful
😪 sleepy: tired
😴 sleeping: zzz tired asleep
😷 mask: sick ill
🤒 fever: sick thermometer ill
🤕 bandage: hurt injured
🤢 nauseated: sick gross
🤧 sneeze: cold sick tissue
🥵 hot face: heat sweating
🥶 cold face: freezing
😵 dizzy face: confused knocked out
🤯 mind blown: exploding head wow
🥳 party face: celebrate birthday
😎 sunglasses: cool
🤓 nerd: geek glasses
🧐 monocle: inspect curious
😕 confused: unsure puzzled
😟 worried: concerned
🙁 frown: sad
😮 surprised: wow open mouth oh
😲 astonished: shocked wow
😳 flushed: embarrassed
🥺 pleading: please puppy eyes beg
😢 crying: sad tear
😭 sobbing: cry sad loud
😱 screaming: scared fear shock
😤 huffing: triumph steam proud
😡 angry: mad rage
🤬 swearing: cursing angry
💀 skull: dead dying
💩 poop: crap
🤡 clown: joke
👻 ghost: halloween boo
👽 alien: space ufo
🤖 robot: bot machine automation`),
  group('People', `
👍 thumbs up: yes ok good agree like approve +1
👎 thumbs down: no bad disagree -1
👏 clapping: applause well done bravo
🙌 raised hands: hooray praise celebrate
👋 waving hand: hello hi bye
🙏 folded hands: please thanks pray
🤝 handshake: deal agreement partner
👌 ok hand: perfect fine
✌️ victory hand: peace two
🤞 crossed fingers: luck hope
🤟 love you gesture: hand
🤘 rock on: metal horns
🤙 call me: hand phone
👈 pointing left: that
👉 pointing right: this
👆 pointing up: above this
👇 pointing down: below
☝️ index finger up: one point
✋ raised hand: stop question high five
🖐️ open hand: five fingers
👊 fist bump: punch
✊ raised fist: power solidarity
💪 flexed arm: strong muscle strength
✍️ writing hand: note sign
👀 eyes: look watching see review
👁️ eye: look see
🧠 brain: smart think idea
🗣️ speaking head: talk say
👤 person outline: user
👥 people: team group users
🤷 shrug: dunno unsure whatever
🤦 facepalm: oops doh
🙋 hand up: question me volunteer
🙅 no gesture: stop cross
🙆 ok gesture: yes arms
🙇 bowing: sorry thanks
💁 tipping hand: info sass
🧑‍💻 at a computer: developer coder technologist
👷 construction worker: builder hard hat
🕵️ detective: spy investigate
🧙 wizard: magic mage
🦸 superhero: hero cape
🥷 ninja: stealth
🧑‍🚀 astronaut: space
🏃 running: run hurry rush
🚶 walking: walk
💃 dancing: dance party
🕺 man dancing: dance disco party
🧘 meditating: calm yoga relax
👶 baby: child new`),
  group('Animals', `
🐶 dog: puppy pet
🐱 cat: kitten pet
🐭 mouse: rodent
🐹 hamster: pet
🐰 rabbit: bunny
🦊 fox: animal
🐻 bear: animal
🐼 panda: bear
🐨 koala: bear
🐯 tiger: cat
🦁 lion: king
🐮 cow: farm
🐷 pig: farm
🐸 frog: toad
🐵 monkey: ape
🙈 see no evil: monkey hide shy
🙉 hear no evil: monkey
🙊 speak no evil: monkey secret
🐔 chicken: hen farm
🐧 penguin: linux tux
🐦 bird: tweet
🐤 chick: baby bird
🦆 duck: rubber quack
🦉 owl: night wise
🦅 eagle: bird
🐺 wolf: animal
🐴 horse: animal
🦄 unicorn: magic
🐝 bee: honey busy
🐛 bug: insect defect error
🦋 butterfly: insect
🐌 snail: slow
🐞 ladybird: ladybug insect
🐢 turtle: slow tortoise
🐍 snake: python
🐙 octopus: sea
🦀 crab: rust sea
🐟 fish: sea
🐬 dolphin: sea
🐳 whale: docker sea
🦈 shark: sea
🐘 elephant: big postgres
🦒 giraffe: tall
🦥 sloth: slow lazy
🦔 hedgehog: spiky
🐾 paw prints: pet
🌵 cactus: desert plant
🌲 tree: evergreen pine
🌱 seedling: plant grow new
🍀 four leaf clover: luck lucky
🍁 maple leaf: autumn fall
🌸 cherry blossom: flower spring
🌹 rose: flower love
🌻 sunflower: flower
💐 bouquet: flowers congratulations`),
  group('Food', `
☕ coffee: break tea hot drink
🍵 tea: green cup drink
🧋 bubble tea: boba drink
🥤 cup with straw: soda drink
🍺 beer: drink pub
🍻 cheers: beers drink celebrate
🥂 clinking glasses: champagne celebrate toast
🍷 wine: drink glass
🍾 champagne: bottle celebrate pop
🍎 apple: fruit red
🍌 banana: fruit
🍇 grapes: fruit
🍓 strawberry: fruit
🍒 cherries: fruit
🍑 peach: fruit
🍍 pineapple: fruit
🍉 watermelon: fruit
🍋 lemon: fruit sour
🥑 avocado: fruit
🍅 tomato: vegetable
🥕 carrot: vegetable
🌽 corn: vegetable
🌶️ hot pepper: chilli spicy
🥐 croissant: bread breakfast
🍞 bread: toast loaf
🧀 cheese: food
🥚 egg: breakfast
🥓 bacon: breakfast
🥞 pancakes: breakfast
🍔 hamburger: burger food
🍟 fries: chips food
🍕 pizza: food slice
🌭 hot dog: food sausage
🥪 sandwich: lunch
🌮 taco: mexican food
🌯 burrito: wrap mexican food
🥗 salad: healthy lunch
🍝 spaghetti: pasta
🍜 noodles: ramen soup
🍣 sushi: japanese fish
🍿 popcorn: movie watching drama
🍩 doughnut: donut sweet
🍪 cookie: biscuit sweet
🎂 birthday cake: party celebrate
🍰 cake: slice sweet dessert
🧁 cupcake: sweet
🍫 chocolate: sweet
🍬 candy: sweet
🍦 ice cream: dessert sweet
🍯 honey: sweet pot`),
  group('Activities', `
🎉 party popper: celebrate tada congratulations hooray
🎊 confetti ball: celebrate party
🎈 balloon: birthday party
🎁 gift: present birthday
🎄 christmas tree: holiday
🎃 pumpkin: halloween
🎆 fireworks: celebrate new year
✨ sparkles: magic new shiny clean
🏆 trophy: win winner award
🥇 gold medal: first win
🥈 silver medal: second
🥉 bronze medal: third
🏅 medal: award sport
⚽ football: soccer ball sport
🏀 basketball: ball sport
🏈 american football: ball sport
⚾ baseball: ball sport
🎾 tennis: ball sport
🏐 volleyball: ball sport
🏉 rugby: ball sport
🎱 billiards: pool eight ball
🏓 table tennis: ping pong
🏸 badminton: sport
⛳ golf: flag hole sport
🎣 fishing: rod phishing
🎿 skiing: winter sport
🏂 snowboarding: winter sport
🏊 swimming: swim sport
🚴 cycling: bike sport
🧗 climbing: sport
🎯 bullseye: target goal dart direct hit
🎲 dice: game random chance
🎮 video game: controller play
🧩 puzzle piece: jigsaw fit
♟️ chess pawn: game strategy
🃏 joker: card poker
🎰 slot machine: gamble luck
🎳 bowling: strike sport
🎨 artist palette: art design paint
🎭 theatre masks: drama
🎤 microphone: sing karaoke
🎧 headphones: music listen
🎸 guitar: music rock
🎹 piano: music keyboard
🥁 drum: music joke
🎺 trumpet: music
🎵 musical note: song music
🎬 clapper board: film movie action`),
  group('Travel', `
🚀 rocket: launch ship release fast
✈️ plane: flight airplane travel
🚁 helicopter: fly
🚗 car: drive
🚕 taxi: cab
🚌 bus: transport
🚑 ambulance: emergency hotfix
🚒 fire engine: truck emergency
🚚 truck: delivery ship
🚜 tractor: farm
🚲 bicycle: bike
🚂 train: steam locomotive
🚆 railway: train commute
⛵ sailing boat: yacht sea
🚢 ship: boat deliver
⚓ anchor: harbour
🛸 flying saucer: ufo
🚧 construction: roadworks in progress wip
🚦 traffic light: signal
🛑 stop sign: halt
🗺️ map: world plan
🧭 compass: direction
🏔️ mountain: snow peak
🏖️ beach: holiday vacation umbrella
🏝️ desert island: holiday vacation
🏕️ camping: tent
🏠 house: home
🏢 office: building work
🏭 factory: production
🏥 hospital: building health
🏦 bank: money building
🌍 globe: earth world
🌙 moon: night crescent
☀️ sun: sunny weather
⛅ partly cloudy: weather sun
☁️ cloud: weather
🌧️ rain: weather cloud
⛈️ storm: weather lightning cloud
❄️ snowflake: cold winter freeze
☃️ snowman: winter
🌈 rainbow: colours pride
🌊 wave: sea water
🌋 volcano: eruption
🌅 sunrise: morning
☔ umbrella: rain
⛺ tent: camping
⭐ star: favourite
🌟 glowing star: shine great
🌞 sun with face: morning sunny
🪐 planet: saturn space`),
  group('Objects', `
💡 light bulb: idea
🔥 fire: hot lit flame
💻 laptop: computer work
🖥️ desktop computer: screen monitor
⌨️ keyboard: type
🖨️ printer: print
📱 mobile phone: smartphone
☎️ telephone: phone call
📷 camera: photo picture
📺 television: tv
🔋 battery: power charge
🔌 plug: power electric
💾 floppy disk: save
📦 package: box parcel release
📧 email: mail message
📬 mailbox: post
📝 memo: note write
📄 document: page file
📁 folder: directory files
📅 calendar: date
📌 pushpin: pin
📎 paperclip: attach
🔗 link: chain url
📈 chart rising: growth up trend
📉 chart falling: down trend
📊 bar chart: stats numbers
📋 clipboard: list tasks
📚 books: read library docs
📖 open book: read docs
🔍 magnifying glass: search find
🔒 locked: secure private
🔓 unlocked: open
🔑 key: password access
🔨 hammer: tool build
🔧 wrench: tool fix spanner
🛠️ tools: fix build maintenance
⚙️ gear: settings
🧪 test tube: experiment testing
🔬 microscope: science
🧹 broom: clean sweep tidy
🧯 fire extinguisher: emergency
🧨 firecracker: dynamite boom
💣 bomb: boom
🛡️ shield: security protect
⏰ alarm clock: time wake
⏳ hourglass: waiting time
⏱️ stopwatch: timer
💰 money bag: budget cost
💳 credit card: pay
💎 gem: diamond quality
🎓 graduation cap: learn study
👑 crown: king queen
🧢 cap: hat
👓 glasses: see
🎒 backpack: school bag
🪄 magic wand: wizard
🗑️ bin: trash delete rubbish
🪑 chair: seat
🔔 bell: notification alert`),
  group('Symbols', `
❤️ heart: red love like
🧡 orange heart: love
💛 yellow heart: love
💚 green heart: love
💙 blue heart: love
💜 purple heart: love
🖤 black heart: love
🤍 white heart: love
💔 broken heart: sad
💕 two hearts: love
💯 hundred: perfect score agree
💥 boom: explosion collision
💫 dizzy: star
💬 speech bubble: chat comment
💭 thought bubble: thinking
💤 zzz: sleep tired
✅ check mark: done yes complete tick
✔️ tick: done yes check
❌ cross mark: no wrong cancel
❎ cross button: no
➕ plus: add
➖ minus: remove subtract
➗ divide: division
✖️ multiply: times
❓ question mark: what why
❗ exclamation mark: important
‼️ double exclamation: important
⚠️ warning: caution careful risk
🚫 prohibited: forbidden no
⛔ no entry: blocked stop
🆗 ok button: fine
🆕 new button: fresh
🆘 sos: help emergency
🔴 red circle: status blocked
🟠 orange circle: status
🟡 yellow circle: status risk
🟢 green circle: status go
🔵 blue circle: status
⚪ white circle: status
⚫ black circle: status
⬆️ up arrow: north
⬇️ down arrow: south
⬅️ left arrow: back
➡️ right arrow: next forward
🔄 refresh: repeat sync again
🔁 repeat: loop again
⏩ fast forward: skip
⏸️ pause: hold break
▶️ play: start
⏹️ stop button: end
♻️ recycle: refactor reuse
♾️ infinity: forever
🏁 chequered flag: finish done race
🚩 red flag: warning
🏳️ white flag: surrender
🏳️‍🌈 rainbow flag: pride
⚡ lightning: fast power zap thunder
💧 droplet: water
💢 anger symbol: mad
🎶 musical notes: song music`),
];
const ALL = EMOJI.flatMap(g => g.list);

/** The reactions a message offers before the whole picker. */
export const QUICK = ['👍', '❤️', '😂', '🎉', '😮', '👀'] as const;

/** One pictograph, with a skin tone or the mark that asks for the coloured drawing; ©, ® and ™ alone are text. */
const PIC = '(?![©®™])\\p{Extended_Pictographic}(?:\\p{Emoji_Modifier}|\\uFE0F)?';
/** A flag, a keycap, or pictographs joined into one (a family has four, the longest have six), with a subdivision
 * flag's tags. */
const ONE = `(?:\\p{Regional_Indicator}{2}|[0-9#*]\\uFE0F?\\u20E3|${PIC}(?:\\u200D${PIC}){0,5}(?:[\\u{E0020}-\\u{E007E}]{1,8}\\u{E007F})?)`;
const EXACT = new RegExp(`^${ONE}$`, 'u'), FEW = new RegExp(`^${ONE}(?:\\s*${ONE}){0,2}$`, 'u');

/** v as one emoji, spelt one way however it was typed (❤ and ❤️ are the same reaction), or '' when it isn't one. */
export function emojiOf(v: unknown): string {
  if (typeof v !== 'string' || v.length > 64) return '';
  const s = v.trim();
  if (!EXACT.test(s)) return '';
  const bare = s.replaceAll('\uFE0F', '');
  return /^[0-9#*]/.test(bare) ? bare[0]! + '\uFE0F' + bare.slice(1)
    : bare.replace(/(?!\p{Emoji_Presentation})\p{Extended_Pictographic}(?!\p{Emoji_Modifier})/gu, '$&\uFE0F');
}
/** A message of one to three emoji and nothing else, drawn large. */
export const emojiOnly = (s: string) => FEW.test(s.trim());

const NAMES = new Map(ALL.map(x => [x.e, x.name]));
/** What an emoji is called; one that isn't in the list is its own name, which a screen reader reads. */
export const emojiName = (e: string) => NAMES.get(e) ?? NAMES.get(emojiOf(e.replace(/\p{Emoji_Modifier}/gu, ''))) ?? e;

const split = (s: string) => s.toLowerCase().split(/[\s_:-]+/).filter(Boolean);
/** The emoji q finds, best first: its name is q, it starts with q, a word of its name does, then its other words. Every word
 * typed has to start one of the emoji's. */
export function searchEmoji(q: string, max = Infinity): Emoji[] {
  const want = split(q), whole = want.join(' ');
  if (!want.length) return [];
  const hits: [number, Emoji][] = [];
  for (const x of ALL) {
    const name = split(x.name), all = [...name, ...split(x.words)];
    if (!want.every(w => all.some(a => a.startsWith(w)))) continue;
    const n = name.join(' ');
    hits.push([n === whole ? 0 : n.startsWith(whole) ? 1 : want.every(w => name.some(a => a.startsWith(w))) ? 2 : 3, x]);
  }
  return hits.sort((a, b) => a[0] - b[0]).slice(0, max).map(h => h[1]);
}
/** The `:name` being typed before the caret: a colon at the start of a word and at least two letters, so `:)` and 10:30
 * stay as they are. */
export function emojiTrigger(s: string, caret: number): { start: number; q: string } | null {
  const m = /(?:^|\s):([a-z][a-z0-9_-]+)$/i.exec(s.slice(0, caret));
  return m ? { start: caret - m[1]!.length - 1, q: m[1]! } : null;
}
