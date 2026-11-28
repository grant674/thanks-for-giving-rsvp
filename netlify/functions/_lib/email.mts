import { Resend } from "resend";
import { EVENT, FROM, REPLY_TO, SITE_URL } from "./config.mts";
import { logEmail, isWaitlisted, type Rsvp } from "./db.mts";

// Matches the landing page and the final Save the Date: steel navy, bright blue accent.
const C = { cream: "#F6F8FB", paper: "#FFFFFF", char: "#183C60", dim: "#5A6B80", red: "#183C60", navy: "#183C60", accent: "#2D9BFC", ink: "#1A6FCB", line: "#D9E2EC", deep: "#122E4A" };

function esc(s: string | null | undefined): string {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

// Branded shell shared by every message. Inline CSS only, table layout, reads well in Outlook and Gmail.
export function shell(opts: { eyebrow: string; headline: string; bodyHtml: string; preheader?: string }): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(opts.headline)}</title></head>
<body style="margin:0;padding:0;background:${C.cream};">
<span style="display:none;font-size:1px;color:${C.cream};max-height:0;overflow:hidden;">${esc(opts.preheader || "")}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.cream};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:${C.paper};border:1px solid ${C.navy};">
<tr><td style="background:${C.red};padding:36px 40px 30px;text-align:center;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:4px;text-transform:uppercase;color:${C.accent};font-weight:bold;">${esc(opts.eyebrow)}</div>
<div style="padding-top:14px;font-family:'Arial Narrow','Helvetica Neue Condensed',Impact,Arial,sans-serif;font-size:44px;line-height:.95;font-weight:bold;text-transform:uppercase;color:#ffffff;">Thanks for Answering <span style="color:${C.accent};">the Call</span></div>
<div style="padding-top:12px;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#C9D6E6;">A Celebration of Firefighters and Those Who Support Them</div>
</td></tr>
<tr><td style="padding:24px 40px 8px;font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:bold;color:${C.char};">${esc(opts.headline)}</td></tr>
<tr><td style="padding:0 40px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:${C.char};">${opts.bodyHtml}</td></tr>
<tr><td style="padding:0 40px;"><div style="border-top:1px solid ${C.navy};"></div></td></tr>
<tr><td style="padding:18px 40px 28px;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:2px;text-transform:uppercase;color:${C.navy};line-height:1.7;">Hosted by ${esc(EVENT.host)}<br>In support of ${esc(EVENT.beneficiaries)}</td></tr>
</table>
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;"><tr><td style="padding:14px 8px;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:${C.dim};">Questions: ${esc(EVENT.contactName)}, <a href="mailto:${EVENT.contactEmail}" style="color:${C.navy};">${EVENT.contactEmail}</a> · ${esc(EVENT.contactPhone)}</td></tr></table>
</td></tr></table></body></html>`;
}

export function factsBlock(): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0;border:1px solid ${C.line};background:#fff;"><tr><td style="padding:18px 20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:${C.char};">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:3px;text-transform:uppercase;color:${C.navy};">When</div>
<div style="font-weight:bold;font-size:18px;">${esc(EVENT.dateLabel)}</div>
<div>${EVENT.schedule.map(esc).join("<br>")}</div>
<div style="height:12px;"></div>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:3px;text-transform:uppercase;color:${C.navy};">Where</div>
<div style="font-weight:bold;font-size:18px;">${esc(EVENT.venue)}</div>
<div>${esc(EVENT.address1)}<br>${esc(EVENT.address2)} · <a href="${EVENT.mapsUrl}" style="color:${C.navy};">Map</a></div>
<div style="color:${C.dim};font-style:italic;">${esc(EVENT.parking)}</div>
</td></tr></table>`;
}

export function button(label: string, href: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:18px auto;"><tr><td style="background:${C.ink};"><a href="${href}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-size:13px;letter-spacing:3px;text-transform:uppercase;font-weight:bold;color:#ffffff;text-decoration:none;">${esc(label)}</a></td></tr></table>`;
}

export function icsFile(): string {
  // 8:30 to 10:30 AM Phoenix = 15:30 to 17:30 UTC (no DST in Arizona)
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pacheco Ventures//Thanks for Answering the Call//EN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:thanks-for-answering-the-call-2026-12-01@${SITE_URL().replace(/^https?:\/\//, "")}`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
    "DTSTART:20261201T153000Z", "DTEND:20261201T173000Z",
    `SUMMARY:${EVENT.name}`,
    `LOCATION:${EVENT.venue}\\, ${EVENT.address1}\\, ${EVENT.address2}`,
    `DESCRIPTION:Hosted by ${EVENT.host}. Check-in and breakfast 8:30 a.m.\\, program 9:15 a.m.\\, networking and optional museum tour 10:00 a.m.\\, concludes 10:30 a.m. ${EVENT.parking}`,
    `URL:${SITE_URL()}`,
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}

export function confirmationHtml(r: Rsvp): string {
  const first = esc(r.first_name);
  if (isWaitlisted(r)) return waitlistHtml(r);
  if (!r.attending) {
    return shell({
      eyebrow: "Response received",
      headline: `Thank you, ${first}.`,
      preheader: "We have your response for December 1.",
      bodyHtml: `<p>We are sorry you cannot join us on ${esc(EVENT.dateLabel)}, and we appreciate you letting us know.</p>
<p>${esc(EVENT.shortName)} is a nationwide initiative recognizing firefighters and those who support them, and the Phoenix celebration is where it begins. If your plans change, reply to this email and we will do our best to hold a seat.</p>`,
    });
  }
  const guest = r.guest_name ? `<p><strong>Your guest:</strong> ${esc(r.guest_name)}${r.guest_title_org ? `, ${esc(r.guest_title_org)}` : ""}${r.guest_entree ? ` · ${esc(r.guest_entree)}` : ""}</p>` : "";
  return shell({
    eyebrow: "You are confirmed",
    headline: `We look forward to seeing you, ${first}.`,
    preheader: `Confirmed for ${EVENT.dateLabel}. Your entree: ${r.entree || "to be confirmed"}.`,
    bodyHtml: `<p>Your seat is reserved for ${esc(EVENT.shortName)}: A Celebration of Firefighters and Those Who Support Them. On GivingTuesday we will celebrate Arizona’s fire service and launch a nationwide initiative recognizing firefighters and the communities behind them.</p>
${factsBlock()}
<p><strong>Your entree:</strong> ${esc(r.entree || "To be confirmed")}${r.dietary ? `<br><strong>Dietary note:</strong> ${esc(r.dietary)}` : ""}</p>
${guest}
<p>A calendar invitation is attached. We will send arrival details the day before the event. If anything changes, reply to this email.</p>`,
  });
}

// Sent when someone joins the waitlist from the public form. No calendar invitation.
export function waitlistHtml(r: Rsvp): string {
  const first = esc(r.first_name);
  return shell({
    eyebrow: "You are on the waitlist",
    headline: `Thank you, ${first}.`,
    preheader: "The event is currently full. We will email you if a seat opens.",
    bodyHtml: `<p>${esc(EVENT.shortName)} on ${esc(EVENT.dateLabel)} is currently full, and we have added you to the waitlist.</p>
<p><strong>This is not a confirmation.</strong> If a seat opens, we will email you a confirmation with a calendar invitation. Please wait for that email before making plans to attend.</p>
<p>With any questions, reply to this email or call ${esc(EVENT.contactName)} at ${esc(EVENT.contactPhone)}.</p>`,
  });
}

// Sent when the event team moves someone from the waitlist to confirmed. Goes with the calendar invitation.
export function seatConfirmedHtml(r: Rsvp): string {
  const first = esc(r.first_name);
  const guest = r.guest_name ? `<p><strong>Your guest:</strong> ${esc(r.guest_name)}${r.guest_title_org ? `, ${esc(r.guest_title_org)}` : ""}${r.guest_entree ? ` · ${esc(r.guest_entree)}` : ""}</p>` : "";
  return shell({
    eyebrow: "Your seat has been confirmed",
    headline: `Good news, ${first}. A seat has opened for you.`,
    preheader: `You are off the waitlist and confirmed for ${EVENT.dateLabel}.`,
    bodyHtml: `<p>You are off the waitlist. Your seat has been confirmed for ${esc(EVENT.shortName)}: A Celebration of Firefighters and Those Who Support Them.</p>
${factsBlock()}
<p><strong>Your entree:</strong> ${esc(r.entree || "To be confirmed")}${r.dietary ? `<br><strong>Dietary note:</strong> ${esc(r.dietary)}` : ""}</p>
${guest}
<p>A calendar invitation is attached. Doors open at 8:30 a.m.; check in at the table inside the museum entrance. If you can no longer attend, please reply to this email so we can offer the seat to someone else.</p>`,
  });
}

export function reminderHtml(kind: string, r: { first_name: string | null }): string {
  const first = esc(r.first_name || "there");
  if (kind === "reminder_2wk") {
    return shell({
      eyebrow: "A reminder to reply",
      headline: `${first}, may we save you a seat?`,
      preheader: `Please reply by ${EVENT.rsvpDeadline}.`,
      bodyHtml: `<p>${esc(EVENT.host)} invites you to ${esc(EVENT.shortName)}, a GivingTuesday breakfast celebrating Arizona’s fire service with elected officials, fire service leaders and community partners, and launching a nationwide initiative recognizing firefighters and those who support them.</p>
${factsBlock()}
<p>Seating is limited and the caterer needs our count soon. Please let us know by <strong>${esc(EVENT.rsvpDeadline)}</strong>.</p>
${button("RSVP now", SITE_URL())}`,
    });
  }
  if (kind === "reminder_1wk") {
    return shell({
      eyebrow: "One week out",
      headline: `${first}, we will see you Tuesday the 1st.`,
      preheader: "Your seat is reserved. Here are the details again.",
      bodyHtml: `<p>A quick note one week ahead of ${esc(EVENT.shortName)}. Your seat is reserved, and we have shared your breakfast selection with the caterer.</p>
${factsBlock()}
<p>The program begins at 9:15 a.m. and the morning wraps by 10:30. If you need to change your response or your guest, reply to this email.</p>`,
    });
  }
  return shell({
    eyebrow: "Tomorrow morning",
    headline: `${first}, here is everything for the morning.`,
    preheader: "Doors open 8:30 AM. Parking is in the museum lot.",
    bodyHtml: `<p>We are looking forward to tomorrow. A few details to make arrival easy:</p>
<ul style="padding-left:20px;margin:8px 0;">
<li><strong>Doors open at 8:30 a.m.</strong> Check in at the table inside the museum entrance, where your name badge will be waiting. Our team will walk you to Gallery 3 for breakfast and the program.</li>
<li><strong>Parking</strong> is complimentary in the museum lot. Look for the fire engine at the entrance.</li>
<li><strong>Program begins at 9:15 a.m.</strong> Networking and an optional museum tour follow at 10:00, and the morning concludes at 10:30.</li>
<li><strong>Media</strong> may attend the program.</li>
</ul>
${factsBlock()}
<p>Day-of contact: ${esc(EVENT.contactName)}, ${esc(EVENT.contactPhone)}.</p>`,
  });
}

export function updateHtml(subject: string, bodyHtml: string, first: string | null): string {
  return shell({ eyebrow: "Event update", headline: subject, preheader: subject, bodyHtml: `<p>Dear ${esc(first || "friend")},</p>${bodyHtml}` });
}

export type SendResult = { ok: boolean; id?: string; error?: string };

export async function sendEmail(opts: { to: string; subject: string; html: string; kind: string; rsvpId?: string | null; attachIcs?: boolean }): Promise<SendResult> {
  if (/\.invalid$/i.test(opts.to)) return { ok: false, error: "No email on file (added by hand)" };
  const key = Netlify.env.get("RESEND_API_KEY");
  if (!key) {
    await logEmail({ kind: opts.kind, to_email: opts.to, rsvp_id: opts.rsvpId ?? null, subject: opts.subject, status: "skipped", error: "RESEND_API_KEY not set" });
    return { ok: false, error: "RESEND_API_KEY not set" };
  }
  const resend = new Resend(key);
  try {
    const { data, error } = await resend.emails.send({
      from: FROM(),
      to: [opts.to],
      replyTo: REPLY_TO(),
      subject: opts.subject,
      html: opts.html,
      attachments: opts.attachIcs ? [{ filename: "thanks-for-answering-the-call.ics", content: Buffer.from(icsFile()).toString("base64"), contentType: "text/calendar" }] : undefined,
    });
    if (error) throw new Error(error.message);
    await logEmail({ kind: opts.kind, to_email: opts.to, rsvp_id: opts.rsvpId ?? null, subject: opts.subject, provider_id: data?.id ?? null });
    return { ok: true, id: data?.id };
  } catch (e: any) {
    await logEmail({ kind: opts.kind, to_email: opts.to, rsvp_id: opts.rsvpId ?? null, subject: opts.subject, status: "failed", error: String(e?.message || e) });
    return { ok: false, error: String(e?.message || e) };
  }
}
