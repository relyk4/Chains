// Every endpoint docs/API.md lists either has an AI tool (a tool's `covers`) or is left out on purpose, with why (epic
// decision 11; since #723 nothing is waiting for a later ticket). mcp.test.ts fails when a row of the API's table is
// neither, or when a mark names a row that is gone. A row is its method cell and its first path, without the query,
// as the table shows them: "GET / PATCH /api/modules". A new endpoint needs a tool or a reason here.

const SIGN_IN = "Sign-in and passwords stay with the person (epic decision 5)";
const SECRET = "Makes or shows a secret: a token can't make another way in (epic decision 5)";
const ADMIN_TOKEN = "Integration settings need the integrations admin token, which an AI shouldn't hold (epic decision 12)";

/** Rows with no tool on purpose, and why (epic decision 12). Scripts can still call most of them through /ext/api/. */
export const LEFT_OUT: Record<string, string> = {
  "POST /api/auth/login": SIGN_IN, "POST /api/auth/logout": SIGN_IN, "POST /api/auth/setup": SIGN_IN, "POST /api/auth/password": SIGN_IN,
  "PUT / DELETE /api/people/{id}/password": SIGN_IN,
  "GET / POST / DELETE /api/feed": SECRET, "GET / POST /api/tokens": SECRET, "DELETE /api/tokens/{id}": SECRET,
  "GET /api/integrations/calendar/me": "Your calendar sync holds your secret calendar address", "PUT /api/integrations/calendar/me": SECRET,
  "POST /api/integrations/calendar/me/sync": "Your calendar sync holds your secret calendar address",
  "any /ext/api/…": "The way a token reaches the API, not an endpoint of its own",
  "POST /ext/mcp": "The tools' own address",
  "GET /feed/{token}.ics": "For calendar apps, signed in by the feed's own address",
  "PUT /api/plans/{id}": "Saves a whole plan document; tools change a plan an edit at a time (#717)",
  "GET /api/export": "Whole-server export (epic decision 12)", "POST /api/team/restore": "Whole-server restore (epic decision 12)",
  "GET /api/team/changes": "The page's live-update poll; a team's history has the changes in words",
  "GET /api/ooo/out": "The page's owner-out flags; calendar_whos_out says who is out",
  "POST /api/timeoff/redo": "Recording a year's end again repairs HR data; left to a PM in the page",
  "GET /api/plans/{id}/mentions": "Fills the page's @ list; a tool's comment names people itself",
  "GET / POST /api/whatsnew": "Which entries of the page's What's new you have read",
  "GET / PUT /api/dashboard/layout": "Your own dashboard layout in the page",
  "GET / DELETE /api/plans/{id}/files/{fid}": "Downloading files, and uploading them, are left out (epic decision 12)",
  "GET / POST /api/chat/{room}": "Meeting chat is people talking to each other in the room (decision 242)", "DELETE /api/chat/{room}/{message}": "Meeting chat is people talking to each other in the room (decision 242)",
  "POST /api/chat/{room}/{message}/reactions": "Meeting chat is people talking to each other in the room (decision 242)",
  "POST /api/poker/{id}/join": "Live meeting actions are for the people in the room (epic decision 12)",
  "GET / DELETE /api/retros/templates": "Templates are picked when a facilitator starts a board in the page",
  "PUT /api/integrations/{kind}": ADMIN_TOKEN, "POST /api/integrations/{kind}/test": ADMIN_TOKEN, "PUT /api/integrations/calendar": ADMIN_TOKEN,
  "PUT /api/integrations/webhook": ADMIN_TOKEN, "POST /api/integrations/webhook/test": ADMIN_TOKEN,
  "POST /api/integrations/gitlab/hook": "GitLab's webhook, signed in by its own token",
};
