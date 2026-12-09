// Retro templates (#385): the built-in column sets a retro can start from. Both sides need them: the server builds the
// board, the page lists them. Every one ends in Actions, whose cards become tasks and carry into the next retro.
// tone picks the column's accent (1–6, --rt-tone-N); a column without one takes the page's default.

export interface RetroCol { id: string; name: string; tone?: number; prompt?: string }
export interface RetroTemplate { id: string; name: string; cols: RetroCol[] }

export const PROMPT_LEN = 120;

const ACTIONS: RetroCol = { id: "actions", name: "Actions", tone: 3, prompt: "What will we do next?" };

export const RETRO_TEMPLATES: readonly RetroTemplate[] = [
  // The default board keeps the columns every earlier board had, with no tones or prompts.
  { id: "default", name: "Went well / To improve / Actions", cols: [{ id: "well", name: "Went well" }, { id: "improve", name: "To improve" }, { id: "actions", name: "Actions" }] },
  { id: "start-stop-continue", name: "Start / Stop / Continue", cols: [
    { id: "start", name: "Start", tone: 1, prompt: "What should we begin doing?" },
    { id: "stop", name: "Stop", tone: 2, prompt: "What isn't helping us?" },
    { id: "continue", name: "Continue", tone: 4, prompt: "What works and should stay?" }, ACTIONS] },
  { id: "4ls", name: "4Ls", cols: [
    { id: "liked", name: "Liked", tone: 1, prompt: "What did you enjoy?" },
    { id: "learned", name: "Learned", tone: 4, prompt: "What did you learn?" },
    { id: "lacked", name: "Lacked", tone: 2, prompt: "What was missing?" },
    { id: "longed", name: "Longed for", tone: 5, prompt: "What do you wish we had?" }, ACTIONS] },
  { id: "mad-sad-glad", name: "Mad / Sad / Glad", cols: [
    { id: "mad", name: "Mad", tone: 2, prompt: "What frustrated you?" },
    { id: "sad", name: "Sad", tone: 5, prompt: "What disappointed you?" },
    { id: "glad", name: "Glad", tone: 1, prompt: "What made you happy?" }, ACTIONS] },
  { id: "sailboat", name: "Sailboat", cols: [
    { id: "wind", name: "Wind", tone: 1, prompt: "What pushed us forward?" },
    { id: "anchors", name: "Anchors", tone: 2, prompt: "What held us back?" },
    { id: "rocks", name: "Rocks", tone: 6, prompt: "What risks lie ahead?" },
    { id: "island", name: "Island", tone: 4, prompt: "Where are we heading?" }, ACTIONS] },
];
