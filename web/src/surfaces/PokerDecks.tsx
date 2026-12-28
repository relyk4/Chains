// Scrum poker's team decks (#403): a dialog from the session options that lists the decks your team made, and adds,
// edits and deletes them. Values are typed as one line, "1, 2, 3, Day=8": a card's points after = when it isn't a
// number (model/poker.ts parseDeck()).
import { useState, type FormEvent } from 'react';
import { deckText, parseDeck } from '../model/poker';
import { deleteDeck, pokerDecks, saveDeck, type TeamDeck } from '../state/poker';
import { toast } from '../state/store';
import { IconButton } from '../ui/controls';
import { DialogShell, focusCancel } from '../ui/Dialog';
import { Ico } from '../ui/Icon';
import { Meta } from '../ui/parts';

export function DecksDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const decks = pokerDecks.use();
  // editing: null for the list, '' for a new deck, else the deck's id.
  const [editing, setEditing] = useState<string | null>(null), [name, setName] = useState(''), [vals, setVals] = useState('');
  // deleting: the deck whose Delete question is open (#646): a deck is the whole team's, typed card by card, and has no
  // Undo; the question closes once it's gone.
  const [deleting, setDeleting] = useState<TeamDeck | null>(null), [busy, setBusy] = useState(false);
  const del = (d: TeamDeck) => { setBusy(true); void deleteDeck(d).then(ok => { setBusy(false); if (ok) setDeleting(null) }) };
  const edit = (d: TeamDeck | null) => { setEditing(d?.id ?? ''); setName(d?.name ?? ''); setVals(d ? deckText(d.cards, d.sp) : '') };
  const close = () => { setEditing(null); onClose() };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const d = parseDeck(vals);
    if (typeof d === 'string') { toast(d); return }
    void saveDeck(editing || null, { name: name.trim(), ...d }).then(ok => { if (ok) setEditing(null) });
  };
  return <DialogShell open={open} onClose={close} dismiss="backdrop" labelledBy="pk-decks-h" className="sm">
    <h2 id="pk-decks-h">Team decks</h2>
    {editing === null ? <>
      <p>Your team's own card values, next to the built-in decks. Anyone on the team can change them; a session keeps the cards it picked.</p>
      {decks?.length ? <ul className="pk-decks" id="pk-decks">{decks.map(d => <li key={d.id}>
        <span className="pk-sn">{d.name}</span><Meta as="span">{deckText(d.cards, d.sp)}</Meta>
        <IconButton icon="pencil" className="sm" data-deckedit={d.id} label={`Edit ${d.name}`} onClick={() => edit(d)} />
        <IconButton icon="trash" className="sm" data-deckdel={d.id} label={`Delete ${d.name}`} onClick={() => setDeleting(d)} />
      </li>)}</ul> : <p className="hint">No team decks yet.</p>}
      <div className="btns"><button className="btn pri" id="pk-deck-new" onClick={() => edit(null)}><Ico n="plus" />New deck</button><button className="btn" onClick={close}>Close</button></div>
    </> : <form onSubmit={save}>
      <label className="field">Name<input id="pk-deck-name" maxLength={60} autoFocus value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="field">Cards, in order<input id="pk-deck-vals" placeholder="1, 2, 3, 5, 8" value={vals} onChange={e => setVals(e.target.value)} /></label>
      <p className="hint">Separate cards with commas. A number card is worth its points; give another card points with =, like Day=8. The not sure card (?) is added.</p>
      <div className="btns"><button className="btn pri" id="pk-deck-save" type="submit" disabled={!name.trim() || !vals.trim()}><Ico n="check" />Save deck</button><button className="btn" type="button" onClick={() => setEditing(null)}>Back</button></div>
    </form>}
    <DialogShell open={!!deleting} onClose={() => setDeleting(null)} dismiss="backdrop" labelledBy="pk-deck-del-h" onOpenAutoFocus={focusCancel} id="pk-deck-del-dlg" className="sm">
      {deleting ? <><h2 id="pk-deck-del-h">{`Delete ${deleting.name}?`}</h2>
        <p>{`Its cards (${deckText(deleting.cards, deleting.sp)}) are deleted for ${deleting.team ?? 'everyone'}. Sessions using it keep its cards. This can't be undone.`}</p>
        <div className="btns"><button className="btn danger" id="pk-deck-del-ok" disabled={busy} onClick={() => del(deleting)}><Ico n="trash" />Delete deck</button>
          <button className="btn" onClick={() => setDeleting(null)}>Cancel</button></div></> : null}
    </DialogShell>
  </DialogShell>;
}
