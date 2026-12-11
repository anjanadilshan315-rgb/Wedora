"use client";
import { useRef, useState } from "react";
import { ArrowUpRight, Download, FileSpreadsheet, RefreshCw, Users } from "lucide-react";
import { premiumAnalytics, premiumGuestCsv, type PremiumDetails, type PremiumSnapshot } from "@/lib/premium-invitation";
import { premiumRequest } from "@/lib/premium-studio-client";
import ShareInvitation from "@/components/basic-studio/ShareInvitation";
import stylesShare from "@/components/basic-studio/ShareInvitation.module.css";
import styles from "./PremiumStudio.module.css";

export default function PremiumDashboard({ snapshot, details, busy, perform, onSnapshot }: {
  snapshot: PremiumSnapshot | null; details: PremiumDetails; busy: boolean;
  perform: (action: () => Promise<void>) => Promise<void>; onSnapshot: (snapshot: PremiumSnapshot) => void;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [name, setName] = useState("");
  const [sharing, setSharing] = useState("");
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const [shareUrls, setShareUrls] = useState<Record<string, string>>({});
  const guests = snapshot?.guests ?? [];
  const invitation = snapshot?.invitation;
  const analytics = premiumAnalytics(guests, details);
  const path = invitation ? `/celebrate/premium/${invitation.slug}` : "";
  const visible = guests.filter((g) => (status === "all" || g.status === status) && `${g.name} ${g.group} ${g.notes}`.toLowerCase().includes(search.toLowerCase()));
  function downloadCsv() {
    const url = URL.createObjectURL(new Blob([premiumGuestCsv(guests, details)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "premium-wedding-guests.csv"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function downloadGuestTemplate() {
    const csv = "\uFEFFName,Phone\r\nAlex & Jamie,+94771234567\r\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "wedora-guest-list.csv"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function importGuestFile(file: File) {
    setImporting(true); setImportNotice("");
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Please save your Excel guest list as CSV before uploading.");
      const content = await file.text();
      const matrix: string[][] = [];
      let row: string[] = [], cell = "", quoted = false;
      for (let i = content.charCodeAt(0) === 0xfeff ? 1 : 0; i < content.length; i += 1) {
        const char = content[i];
        if (char === '"' && quoted && content[i + 1] === '"') { cell += '"'; i += 1; }
        else if (char === '"') quoted = !quoted;
        else if (char === "," && !quoted) { row.push(cell); cell = ""; }
        else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && content[i + 1] === "\n") i += 1; row.push(cell); if (row.some((value) => value.trim())) matrix.push(row); row = []; cell = ""; }
        else cell += char;
      }
      if (quoted) throw new Error("Check the quotation marks in your guest file.");
      row.push(cell); if (row.some((value) => value.trim())) matrix.push(row);
      const headers = matrix.shift()?.map((header) => header.trim().toLowerCase()) ?? [];
      const nameColumn = headers.indexOf("name");
      if (nameColumn < 0) throw new Error("The file needs a Name heading. Download the sample list to get the right format.");
      const phoneColumn = headers.indexOf("phone");
      const rows = matrix.map((values) => ({ name: values[nameColumn]?.trim() ?? "", phone: phoneColumn < 0 ? "" : values[phoneColumn]?.trim() ?? "" }));
      if (!rows.length) throw new Error("This file has no guest rows.");
      if (rows.length > 500) throw new Error("Upload up to 500 guests at a time.");
      const names = rows.map((row) => row.name?.trim()).filter((guestName): guestName is string => Boolean(guestName));
      if (!names.length) throw new Error("No guest names were found in the file.");
      if (names.some((guestName) => guestName.length > 150)) throw new Error("Guest names must be 150 characters or fewer.");
      const unique = [...new Map(names.map((guestName) => [guestName.toLocaleLowerCase(), guestName])).values()];
      const existing = new Set((snapshot?.guests ?? []).map((guest) => guest.name.toLocaleLowerCase()));
      const fresh = unique.filter((guestName) => !existing.has(guestName.toLocaleLowerCase()));
      let current = snapshot;
      let imported = 0;
      for (let index = 0; index < fresh.length; index += 1) {
        try {
          current = await premiumRequest<PremiumSnapshot>("guests", "POST", { name: fresh[index] });
          imported += 1;
          if (index === 0 || (index + 1) % 20 === 0 || index === fresh.length - 1) onSnapshot(current);
        } catch (error) {
          if (error instanceof Error && error.message.toLowerCase().includes("already on your list")) continue;
          if (current) onSnapshot(current);
          throw new Error(`${imported} guests added before the import stopped. ${error instanceof Error ? error.message : "Please try again."}`);
        }
      }
      if (current) onSnapshot(current);
      setImportNotice(`${imported} guest${imported === 1 ? "" : "s"} added${unique.length - imported ? `; ${unique.length - imported} duplicate${unique.length - imported === 1 ? "" : "s"} skipped` : ""}. Phone numbers are used directly from your spreadsheet when you send invitations; they are not saved in your guest account.`);
    } catch (error) {
      setImportNotice(error instanceof Error ? error.message : "Guest list import failed.");
    } finally { setImporting(false); if (importInput.current) importInput.current.value = ""; }
  }
  return <div className={styles.dashboard}>
    <div className={styles.statGrid}>{[["Invitation parties", analytics.invited], ["Attending people", analytics.attending], ["Awaiting reply", analytics.pending], ["Declined parties", analytics.declined]].map(([label, n]) => <div key={label} className={styles.stat}><span>{label}</span><strong>{n}</strong></div>)}</div>
    <section className={styles.panel}><div className={styles.panelHeading}><div><span>01 / INVITATION ANALYTICS</span><h2>A little closer to everyone.</h2></div><button type="button" className={styles.secondary} disabled={busy || !snapshot} onClick={() => void perform(async () => onSnapshot(await premiumRequest<PremiumSnapshot>("studio")))}><RefreshCw size={14} />Refresh</button></div><div className={styles.analytics}><div><p><strong>{invitation?.views ?? 0}</strong> total invitation opens</p><p><strong>{analytics.opened}</strong> personal links opened</p><small>Opens are page loads, not unique people. Counts start after password access is granted.</small></div><div>{analytics.events.map((event) => <div key={event.id} className={styles.eventBar}><span>{event.name}<strong>{event.count} people</strong></span><progress aria-label={`${event.name} attendance`} max={Math.max(1, analytics.attending)} value={event.count} /></div>)}</div></div></section>
    <section className={styles.panel}><div className={styles.panelHeading}><div><span>02 / YOUR SEATING PLAN</span><h2>A place for every favourite person.</h2></div></div><p className={styles.help}>Create tables in the editor, save your draft, then assign each guest party below. Pending parties reserve one seat; replies reserve their full party size. Declined parties reserve none.</p><div className={styles.tableCards}>{details.seatingTables.map((table) => { const parties = guests.filter((g) => g.tableId === table.id); const places = parties.reduce((n, g) => n + (g.status === "declined" ? 0 : Math.max(1, g.reply?.headCount ?? 1)), 0); return <article key={table.id}><span><Users size={14} />{places} / {table.capacity} seats</span><h3>{table.name}</h3><p>{parties.map((g) => g.name).join(" · ") || "A lovely table, waiting to be filled."}</p></article>; })}</div>{!details.seatingTables.length && <p className={styles.help}>Add seating tables in your invitation editor.</p>}</section>
    <section className={styles.panel}><div className={styles.panelHeading}><div><span>03 / GUEST CONCIERGE</span><h2>Every name. Every thoughtful detail.</h2></div><button type="button" className={styles.secondary} disabled={!guests.length} onClick={downloadCsv}><Download size={14} />Guest CSV</button></div>
      <form className={styles.addGuest} onSubmit={(event) => { event.preventDefault(); void perform(async () => { onSnapshot(await premiumRequest<PremiumSnapshot>("guests", "POST", { name })); setName(""); }); }}><label>Invite a guest<input required maxLength={150} placeholder="Guest or family name" value={name} onChange={(event) => setName(event.target.value)} /></label><button className={styles.primary} disabled={!invitation || busy}>Add to guest list <ArrowUpRight size={14} /></button></form>
      <div className={styles.guestImport}><div><p>Import a guest list</p><small>Upload a CSV file exported from Excel with a Name column. Phone is optional.</small></div><div className={styles.actions}><button type="button" className={styles.secondary} onClick={downloadGuestTemplate}><Download size={14} />Sample CSV</button><button type="button" className={styles.secondary} disabled={!invitation || busy || importing} onClick={() => importInput.current?.click()}><FileSpreadsheet size={14} />{importing ? "Importing…" : "Upload guest list"}</button><input ref={importInput} type="file" accept=".csv,text/csv" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void importGuestFile(file); }} /></div></div>{importNotice && <p role="status" className={styles.help}>{importNotice}</p>}
      <p className={styles.help}>Unlimited guest invitations under fair use. Each guest receives an individual link after publication.</p>
      <div className={styles.filters}><label>Find a guest<input type="search" value={search} placeholder="Name, group or private note" onChange={(event) => setSearch(event.target.value)} /></label><label>Attendance<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">All guests</option><option value="pending">Awaiting reply</option><option value="attending">Attending</option><option value="declined">Declined</option></select></label></div>
      <div className={styles.guestList}>{visible.map((guest) => <article key={guest.token} className={styles.guestCard}>
        <div className={styles.guestSummary}><div><h3>{guest.name}</h3><p>{guest.group || "Guest party"} · {guest.reply?.headCount ?? "No"} confirmed {guest.reply?.headCount === 1 ? "place" : "places"}</p></div><span className={styles.status} data-status={guest.status}>{guest.status === "pending" ? "Awaiting reply" : guest.status}</span></div>
        {guest.reply && <div className={styles.replyDetails}><p>{guest.reply.events.map((id) => details.events.find((e) => e.id === id)?.name ?? id).join(" · ")}</p>{guest.reply.dietary && <p>Dietary: {guest.reply.dietary}</p>}{guest.reply.message && <p>“{guest.reply.message}”</p>}{details.questions.map((q) => guest.reply?.answers[q.id] ? <p key={q.id}><strong>{q.label}</strong> {guest.reply.answers[q.id]}</p> : null)}</div>}
        <div className={styles.guestActions}><span>{guest.openedAt ? `Personal link opened ${guest.visits} ${guest.visits === 1 ? "time" : "times"}` : "Personal link not opened yet"}</span><button type="button" disabled={!invitation?.published} onClick={() => setSharing(sharing === guest.token ? "" : guest.token)}>Share personal link</button></div>
        <details><summary>Edit guest &amp; seating</summary><form className={styles.guestEdit} onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); void perform(async () => onSnapshot(await premiumRequest<PremiumSnapshot>("guests", "PATCH", { token: guest.token, name: data.get("name"), group: data.get("group"), notes: data.get("notes"), tableId: data.get("tableId") }))); }}><label>Guest name<input name="name" required maxLength={150} defaultValue={guest.name} /></label><label>Group<input name="group" maxLength={100} defaultValue={guest.group} placeholder="Family, friends…" /></label><label>Seating table<select name="tableId" defaultValue={guest.tableId}><option value="">Not assigned</option>{details.seatingTables.map((table) => <option key={table.id} value={table.id}>{table.name} · {table.capacity} seats</option>)}</select></label><label>Private planning notes<textarea name="notes" rows={2} maxLength={1000} defaultValue={guest.notes} /></label><div className={styles.actions}><button className={styles.primary} disabled={busy}>Save guest</button><button type="button" className={styles.danger} disabled={busy} onClick={() => { if (confirm(`Remove ${guest.name}, their reply and personal link?`)) void perform(async () => onSnapshot(await premiumRequest<PremiumSnapshot>("guests", "DELETE", { token: guest.token }))); }}>Remove guest</button></div></form></details>
        {sharing === guest.token && invitation?.published && <div className={styles.sharePanel}><ShareInvitation path={`${path}?guest=${guest.token}`} title={`A personal wedding invitation for ${guest.name}`} /><label>WhatsApp number · optional<input type="tel" placeholder="94771234567" value={shareUrls[guest.token] ?? ""} onChange={(event) => setShareUrls((current) => ({ ...current, [guest.token]: event.target.value }))} /></label><button type="button" className={`${stylesShare.button} ${stylesShare.whatsapp}`} onClick={() => { const url = new URL(`${path}?guest=${guest.token}`, window.location.origin).href; const text = `Dear ${guest.name},\nYou are warmly invited to celebrate with us.\n${url}`; window.open(`https://wa.me/${shareUrls[guest.token] ? shareUrls[guest.token].replace(/\D/g, "") : ""}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer"); }}>Send on WhatsApp</button></div>}
      </article>)}</div>{!visible.length && <p className={styles.empty}>Your lovely guest list starts here.</p>}
    </section>
    <section className={styles.panel}><div className={styles.panelHeading}><div><span>04 / READY TO SHARE</span><h2>Your celebration, one beautiful link away.</h2></div></div>{invitation?.published ? <div className={styles.sharePanel}><ShareInvitation path={path} title={`${details.brideName} & ${details.groomName} · Wedding invitation`} /></div> : <p className={styles.help}>Save and publish your invitation from the editor to create live sharing links.</p>}</section>
  </div>;
}
