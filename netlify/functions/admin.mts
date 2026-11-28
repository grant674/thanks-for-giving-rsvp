import type { Config, Context } from "@netlify/functions";
import { db, isWaitlisted, cleanNotes } from "./_lib/db.mts";
import { requireAdmin } from "./_lib/auth.mts";
import { recipientsFor } from "./_lib/audience.mts";
import { sendEmail, updateHtml, reminderHtml, confirmationHtml, seatConfirmedHtml } from "./_lib/email.mts";
import { REMINDERS, type Audience } from "./_lib/config.mts";

// Admin API behind the shared key. Routes:
//   GET  /api/admin/summary          counts, entree totals, reminder status
//   GET  /api/admin/rsvps            all RSVPs (JSON); ?format=csv for the caterer and seating
//   GET  /api/admin/invitees         invite list
//   POST /api/admin/invitees         { csv: "first_name,last_name,title,organization,category,email,phone\n..." } upsert by email
//   POST /api/admin/send             { audience, subject, body_html, test_to? } send an update (test_to sends one copy only)
//   POST /api/admin/send-reminder    { kind, test_to? } send a scheduled reminder now
//   POST /api/admin/resend-confirmation { rsvp_id }
//   POST /api/admin/confirm-waitlist { rsvp_id } move a waitlisted guest to confirmed; sends "Your seat has been confirmed" with the calendar invitation
//   POST /api/admin/add-rsvps        { rows: [{ first_name, last_name, title?, organization?, email?, entree?, notes?, attending? ("No" = declined) }] } RSVPs taken by phone or email; no confirmation sent
//   POST /api/admin/delete-rsvp      { rsvp_ids: [] } permanently remove selected responses (bots, duplicates)

export default async (req: Request, context: Context) => {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const action = context.params.action;
  const supabase = db();

  if (req.method === "GET" && action === "summary") {
    const { data: rsvps } = await supabase.from("tfg_rsvps").select("attending,guest_name,notes");
    const { count: invitees } = await supabase.from("tfg_invitees").select("id", { count: "exact", head: true });
    const { data: entrees } = await supabase.from("tfg_entree_counts").select("*");
    const { data: log } = await supabase.from("tfg_email_log").select("kind,status");
    const confirmed = (rsvps || []).filter(r => r.attending);
    const waitlist = (rsvps || []).filter(r => isWaitlisted(r));
    const seats = confirmed.length + confirmed.filter(r => r.guest_name).length;
    const emailStats: Record<string, Record<string, number>> = {};
    for (const l of log || []) { emailStats[l.kind] ??= {}; emailStats[l.kind][l.status] = (emailStats[l.kind][l.status] || 0) + 1; }
    return Response.json({
      invitees: invitees || 0,
      responses: (rsvps || []).length,
      confirmed: confirmed.length,
      waitlist: waitlist.length,
      waitlistSeats: waitlist.length + waitlist.filter(r => r.guest_name).length,
      declined: (rsvps || []).filter(r => !r.attending && !isWaitlisted(r)).length,
      seats,
      entrees: entrees || [],
      reminders: REMINDERS.map(r => ({ ...r, log: emailStats[r.kind] || {} })),
      email: emailStats,
    });
  }

  if (req.method === "GET" && action === "rsvps") {
    const { data } = await supabase.from("tfg_rsvps").select("*").order("created_at", { ascending: false });
    const url = new URL(req.url);
    if (url.searchParams.get("format") === "csv") {
      const cols = ["created_at", "attending", "first_name", "last_name", "title", "organization", "email", "phone", "entree", "dietary", "guest_name", "guest_title_org", "guest_entree", "guest_dietary", "notes", "confirmation_sent_at"];
      const q = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = [cols.join(","), ...(data || []).map(r => cols.map(c => q(c === "attending" ? (r.attending ? "Yes" : isWaitlisted(r) ? "Waitlist" : "No") : c === "notes" ? cleanNotes(r.notes) : (r as any)[c])).join(","))].join("\r\n");
      return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="thanks-for-giving-rsvps-${new Date().toISOString().slice(0, 10)}.csv"` } });
    }
    return Response.json({ rsvps: (data || []).map(({ manage_token, source_ip, user_agent, ...r }) => ({ ...r, waitlisted: isWaitlisted(r), notes: cleanNotes(r.notes) })) });
  }

  if (req.method === "GET" && action === "invitees") {
    const { data } = await supabase.from("tfg_invitees").select("*").order("last_name");
    return Response.json({ invitees: data || [] });
  }

  if (req.method === "POST" && action === "invitees") {
    const { csv } = await req.json();
    const lines = String(csv || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return Response.json({ error: "Paste a header row plus at least one invitee." }, { status: 400 });
    const header = lines[0].split(",").map(h => h.trim().toLowerCase().replace(/\s+/g, "_"));
    const rows = lines.slice(1).map(l => {
      const cells = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map(c => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()) || [];
      const o: Record<string, string | null> = {};
      header.forEach((h, i) => { if (["first_name", "last_name", "title", "organization", "category", "email", "phone", "notes"].includes(h)) o[h] = cells[i] || null; });
      if (o.email) o.email = o.email.toLowerCase();
      return o;
    }).filter(o => o.email);
    const { error, data } = await supabase.from("tfg_invitees").upsert(rows, { onConflict: "email" }).select("id");
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ upserted: data?.length || 0 });
  }

  if (req.method === "POST" && action === "send") {
    const { audience, subject, body_html, test_to } = await req.json() as { audience: Audience; subject: string; body_html: string; test_to?: string };
    if (!subject || !body_html) return Response.json({ error: "Subject and body are required." }, { status: 400 });
    if (test_to) {
      const res = await sendEmail({ to: test_to, subject: `[TEST] ${subject}`, html: updateHtml(subject, body_html, "Test"), kind: "test" });
      return Response.json({ test: true, ...res });
    }
    const people = await recipientsFor(audience);
    let sent = 0, failed = 0;
    for (const p of people) {
      const res = await sendEmail({ to: p.email, subject, html: updateHtml(subject, body_html, p.first_name), kind: "update", rsvpId: p.rsvp_id ?? null });
      res.ok ? sent++ : failed++;
    }
    await supabase.from("tfg_updates").insert({ audience, subject, body_html, recipient_count: sent, sent_by: "admin" });
    return Response.json({ audience, recipients: people.length, sent, failed });
  }

  if (req.method === "POST" && action === "send-reminder") {
    const { kind, test_to } = await req.json();
    const rem = REMINDERS.find(r => r.kind === kind);
    if (!rem) return Response.json({ error: "Unknown reminder" }, { status: 400 });
    if (test_to) {
      const res = await sendEmail({ to: test_to, subject: `[TEST] ${rem.subject}`, html: reminderHtml(kind, { first_name: "Test" }), kind: "test" });
      return Response.json({ test: true, ...res });
    }
    const people = await recipientsFor(rem.audience);
    let sent = 0, failed = 0, skipped = 0;
    for (const p of people) {
      const { data: prior } = await supabase.from("tfg_email_log").select("id").eq("kind", kind).eq("status", "sent").ilike("to_email", p.email).limit(1);
      if (prior && prior.length) { skipped++; continue; }
      const res = await sendEmail({ to: p.email, subject: rem.subject, html: reminderHtml(kind, p), kind, rsvpId: p.rsvp_id ?? null });
      res.ok ? sent++ : failed++;
    }
    return Response.json({ kind, recipients: people.length, sent, skipped, failed });
  }

  if (req.method === "POST" && action === "resend-confirmation") {
    const { rsvp_id } = await req.json();
    const { data: r } = await supabase.from("tfg_rsvps").select("*").eq("id", rsvp_id).single();
    if (!r) return Response.json({ error: "Not found" }, { status: 404 });
    const onWaitlist = isWaitlisted(r);
    const subject = onWaitlist ? "You are on the waitlist: Thanks for Answering the Call" : r.attending ? "You are confirmed: Thanks for Answering the Call" : "Thank you for your response: Thanks for Answering the Call";
    const res = await sendEmail({ to: r.email, subject, html: confirmationHtml(r), kind: onWaitlist ? "waitlist" : "confirmation", rsvpId: r.id, attachIcs: r.attending });
    return Response.json(res);
  }

  if (req.method === "POST" && action === "confirm-waitlist") {
    const { rsvp_id } = await req.json();
    const { data: r } = await supabase.from("tfg_rsvps").select("*").eq("id", rsvp_id).single();
    if (!r) return Response.json({ error: "Not found" }, { status: 404 });
    if (!isWaitlisted(r)) return Response.json({ error: "This guest is not on the waitlist." }, { status: 400 });
    // The attending filter makes a double click a no-op, so the email goes out once.
    const { data: moved, error } = await supabase.from("tfg_rsvps").update({ attending: true, notes: cleanNotes(r.notes), updated_at: new Date().toISOString() }).eq("id", r.id).eq("attending", false).select("*").maybeSingle();
    if (error) return Response.json({ error: error.message }, { status: 500 });
    if (!moved) return Response.json({ error: "This guest is not on the waitlist." }, { status: 400 });
    const res = await sendEmail({ to: moved.email, subject: "Your seat has been confirmed: Thanks for Answering the Call", html: seatConfirmedHtml(moved), kind: "waitlist_confirmed", rsvpId: moved.id, attachIcs: true });
    if (res.ok) await supabase.from("tfg_rsvps").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", moved.id);
    return Response.json({ ok: true, confirmed: true, email_sent: res.ok, email_error: res.error ?? null });
  }

  if (req.method === "POST" && action === "add-rsvps") {
    const body = await req.json();
    const rows: any[] = Array.isArray(body.rows) ? body.rows.slice(0, 50) : [];
    const t = (v: any, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const added: any[] = [], skipped: any[] = [];
    for (const raw of rows) {
      const first_name = t(raw.first_name, 80), last_name = t(raw.last_name, 80);
      if (!first_name || !last_name) { skipped.push({ name: `${first_name} ${last_name}`.trim(), reason: "First and last name are required" }); continue; }
      let email = t(raw.email).toLowerCase();
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { skipped.push({ name: `${first_name} ${last_name}`, reason: "Email looks wrong" }); continue; }
      // Duplicate check: same email, or same first and last name.
      const dupe = email
        ? await supabase.from("tfg_rsvps").select("id").ilike("email", email).limit(1).maybeSingle()
        : await supabase.from("tfg_rsvps").select("id").ilike("first_name", first_name).ilike("last_name", last_name).limit(1).maybeSingle();
      if (dupe.data) { skipped.push({ name: `${first_name} ${last_name}`, reason: "Already on the RSVP list" }); continue; }
      if (!email) email = `${first_name}.${last_name}`.toLowerCase().replace(/[^a-z0-9.]+/g, "") + "@no-email.invalid";
      const { data: inv } = await supabase.from("tfg_invitees").select("id").ilike("email", email).limit(1).maybeSingle();
      const attending = !/^(no|n|declined?)$/i.test(t(raw.attending));
      const { data, error } = await supabase.from("tfg_rsvps").insert({
        attending, first_name, last_name,
        title: t(raw.title) || null, organization: t(raw.organization) || null, email,
        entree: attending ? t(raw.entree) || null : null, notes: t(raw.notes, 1000) || null,
        invitee_id: inv?.id ?? null, user_agent: "admin: added by hand", updated_at: new Date().toISOString(),
      }).select("id,first_name,last_name").single();
      if (error) skipped.push({ name: `${first_name} ${last_name}`, reason: error.message }); else added.push(data);
    }
    return Response.json({ ok: true, added, skipped });
  }

  if (req.method === "POST" && action === "delete-rsvp") {
    const body = await req.json();
    const ids: string[] = Array.isArray(body.rsvp_ids) ? body.rsvp_ids : body.rsvp_id ? [body.rsvp_id] : [];
    if (!ids.length) return Response.json({ error: "Select at least one response." }, { status: 400 });
    if (ids.length > 50) return Response.json({ error: "Delete at most 50 at a time." }, { status: 400 });
    const { data, error } = await supabase.from("tfg_rsvps").delete().in("id", ids).select("id,first_name,last_name,email");
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ ok: true, deleted: data || [] });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
};

export const config: Config = { path: "/api/admin/:action", method: ["GET", "POST"] };
