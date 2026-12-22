// Every endpoint docs/API.md lists either has an AI tool (a tool's `covers`), is planned in a ticket of epic #706, or
// is left out on purpose, with why (epic decision 11). mcp.test.ts fails when a row of the API's table is none of
// these, or when a mark names a row that is gone. A row is its method cell and its first path, without the query, as
// the table shows them: "GET / PATCH /api/modules".

/** Rows a later ticket of the epic gives a tool: the ticket's number. */
export const PLANNED: Record<string, number> = {
  // #718 read plans; #719 change plans.
  "GET /api/plans": 718, "GET /api/plans/{id}": 718, "GET /api/plans/{id}/versions": 718, "GET /api/plans/{id}/versions/{vid}": 718,
  "GET /api/plans/{id}/changes": 718, "GET /api/search": 718, "GET /api/portfolio": 718,
  "POST /api/plans": 719, "PATCH /api/plans/{id}": 719, "DELETE /api/plans/{id}": 719, "GET /api/plans/{id}/access": 719,
  "PUT /api/plans/{id}/access": 719, "GET / PUT /api/plans/{id}/locks": 719, "PUT /api/plans/{id}/owner": 719,
  "GET /api/plans/{id}/scenarios": 719, "POST /api/plans/{id}/scenarios": 719, "POST /api/plans/{id}/apply": 719,
  "POST /api/plans/{id}/discard": 719, "POST /api/plans/{id}/versions": 719, "POST /api/plans/{id}/restore": 719,
  "POST /api/plans/{id}/edits": 719,
  // #720 holidays, sprints and capacity.
  "POST / DELETE /api/ooo/worked": 720, "GET /api/holidays": 720, "POST /api/holidays": 720, "DELETE /api/holidays/{id}": 720,
  "PUT /api/floating/default": 720, "PUT /api/floating/banking": 720, "PUT /api/floating/people/{id}": 720, "GET /api/timeoff": 720,
  "POST /api/timeoff/check": 720, "POST /api/timeoff/ledger": 720, "POST /api/timeoff/redo": 720, "PUT /api/timeoff/settings": 720,
  "PUT /api/timeoff/people/{id}": 720, "GET /api/sprints": 720, "POST /api/sprints": 720, "PUT / DELETE /api/sprints/cadence": 720,
  "GET / PATCH / DELETE /api/sprints/{id}": 720, "GET /api/capacity": 720, "PATCH /api/capacity/{sprint}/{person}": 720,
  "POST / DELETE /api/capacity/{sprint}/{person}/ack": 720, "GET /api/velocity": 720, "GET /api/workload": 720,
  "POST /api/capacity/{sprint}/copy": 720, "GET /api/pis": 720, "POST /api/pis": 720, "GET / PATCH / DELETE /api/pis/{id}": 720,
  "GET /api/pis/{id}/capacity": 720,
  // #721 people, teams and administration.
  "GET / PATCH /api/modules": 721, "GET /api/audit": 721, "GET /api/people": 721, "PATCH /api/people/{id}": 721,
  "GET / POST /api/teams": 721, "GET / PATCH /api/teams/settings": 721, "PATCH / DELETE /api/teams/{id}": 721,
  "GET /api/team/history": 721, "GET /api/integrations": 721, "GET /api/integrations/jira/sprints": 721,
  "POST /api/integrations/jira/sprints": 721, "POST /api/integrations/jira/sprints/accept": 721,
  "GET /api/integrations/gitlab/sprints": 721, "POST /api/integrations/gitlab/sprints": 721,
  "POST /api/integrations/gitlab/sprints/accept": 721, "GET / POST /api/plans/{id}/sync": 721, "GET /api/plans/{id}/sync/mrs": 721,
  "POST /api/plans/{id}/push": 721,
  // #722 team modules.
  "GET / POST /api/poker": 722, "GET /api/poker/{id}": 722, "GET / POST / PUT / DELETE /api/poker/decks": 722,
  "GET /api/poker/archive/{id}": 722, "POST / PUT / DELETE /api/poker/{id}/stories": 722, "GET / POST /api/retros": 722,
  "GET / DELETE /api/retros/{id}": 722, "GET / DELETE /api/retros/templates": 722, "POST / PATCH / PUT / DELETE /api/retros/{id}/join": 722,
  "GET /api/standups": 722, "GET /api/standups/history": 722, "PUT / DELETE /api/standups/{day}": 722,
  "POST /api/standups/{id}/blockers/{blocker}/raid": 722, "GET / POST /api/pulse": 722, "PUT /api/pulse/questions": 722,
  "PUT / POST / DELETE /api/pulse/{id}/answer": 722, "GET / POST /api/ideas": 722, "PATCH / DELETE /api/ideas/{id}": 722,
  "POST /api/ideas/{id}/vote": 722, "GET / PUT /api/dashboard": 722, "GET /api/objectives": 722, "POST /api/objectives": 722,
  "GET / PATCH / DELETE /api/objectives/{id}": 722, "PUT / PATCH /api/objectives/vote": 722, "GET / PUT /api/objectives/level": 722,
  // #723 comments, decisions, risks, reports and the roadmap (decisions, risks and the roadmap are plan data: #717's edits).
  "GET /api/plans/{id}/comments": 723, "GET / POST /api/plans/{id}/items/{item}/comments": 723, "PATCH / DELETE /api/plans/{id}/comments/{cid}": 723,
  "GET / PUT /api/plans/{id}/watch": 723, "GET /api/inbox": 723, "POST /api/inbox/read": 723, "GET / POST /api/plans/{id}/items/{item}/files": 723,
  "GET /api/plans/{id}/files": 723, "GET /api/plans/{id}/reports": 723, "POST /api/plans/{id}/reports": 723,
  "GET /api/plans/{id}/reports/{rid}": 723, "PATCH /api/plans/{id}/reports/{rid}": 723, "DELETE /api/plans/{id}/reports/{rid}": 723,
};

const SIGN_IN = "Sign-in and passwords stay with the person (epic decision 5)";
const SECRET = "Makes or shows a secret: a token can't make another way in (epic decision 5)";
const ADMIN_TOKEN = "Integration settings need the integrations admin token, which an AI shouldn't hold (epic decision 12)";

/** Rows with no tool on purpose, and why (epic decision 12). Scripts can still call most of them through /ext/api/. */
export const LEFT_OUT: Record<string, string> = {
  "POST /api/auth/login": SIGN_IN, "POST /api/auth/logout": SIGN_IN, "POST /api/auth/setup": SIGN_IN, "POST /api/auth/password": SIGN_IN,
  "PUT / DELETE /api/people/{id}/password": SIGN_IN,
  "POST /api/people": "Adding a person with built-in sign-in sets their password (epic decision 5)",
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
  "GET / PUT /api/dashboard/layout": "Your own dashboard layout in the page",
  "GET / DELETE /api/plans/{id}/files/{fid}": "Downloading files, and uploading them, are left out (epic decision 12)",
  "POST /api/poker/{id}/join": "Live meeting actions are for the people in the room (epic decision 12)",
  "PUT /api/integrations/{kind}": ADMIN_TOKEN, "POST /api/integrations/{kind}/test": ADMIN_TOKEN, "PUT /api/integrations/calendar": ADMIN_TOKEN,
  "PUT /api/integrations/webhook": ADMIN_TOKEN, "POST /api/integrations/webhook/test": ADMIN_TOKEN,
  "POST /api/integrations/gitlab/hook": "GitLab's webhook, signed in by its own token",
};
