// Cloudflare Pages Function: POST /api/workbook-request
// Emails the Leadership Diagnostic Workbook link to the requester and notifies Coach Joe.
// Required environment variables (Cloudflare dashboard > Pages project > Settings > Variables and Secrets):
//   RESEND_API_KEY  secret, from resend.com (free tier covers this volume)
//   FROM_EMAIL      e.g. "Coach Joe <joe@leadershippressurelab.com>" (domain must be verified in Resend)
//   NOTIFY_EMAIL    where new-request alerts go
//   TURNSTILE_SITE_KEY    Turnstile widget site key (public; the page fetches it from this function)
//   TURNSTILE_SECRET_KEY  Turnstile widget secret key (secret). When set, every request must pass Turnstile.
// Optional binding:
//   LEADS           a KV namespace; every request is saved there as a backup lead list

const PDF_PATH = "/downloads/Leadership_Diagnostic_Workbook.pdf";

// GET /api/workbook-request -> tells the page which Turnstile site key to show (none = no widget)
export async function onRequestGet({ env }) {
  return new Response(JSON.stringify({ siteKey: env.TURNSTILE_SITE_KEY || "" }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function passesTurnstile(token, request, env) {
  if (!env.TURNSTILE_SECRET_KEY) return true; // Turnstile not set up yet
  if (!token) return false;
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET_KEY);
  body.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) body.append("remoteip", ip);
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    const out = await r.json();
    return out.success === true;
  } catch {
    return false;
  }
}

export async function onRequestPost({ request, env }) {
  const wantsJson = (request.headers.get("Accept") || "").includes("application/json");
  const reply = (ok, status = 200, msg = "") =>
    wantsJson
      ? new Response(JSON.stringify({ ok, msg }), { status, headers: { "Content-Type": "application/json" } })
      : Response.redirect(new URL(ok ? "/workbook/?sent=1" : "/workbook/?error=1", request.url).toString(), 303);

  let form;
  try { form = await request.formData(); } catch { return reply(false, 400, "Bad form data"); }

  if (form.get("company_website")) return reply(true); // honeypot: quietly accept bots
  const name = String(form.get("first_name") || "").trim().slice(0, 80);
  const email = String(form.get("email") || "").trim().toLowerCase().slice(0, 200);
  const role = String(form.get("role") || "").trim().slice(0, 80);
  const consent = form.get("consent") === "yes";
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !consent) return reply(false, 422, "Missing fields");
  if (!(await passesTurnstile(String(form.get("cf-turnstile-response") || ""), request, env)))
    return reply(false, 403, "Verification failed");

  const pdfUrl = new URL(PDF_PATH, request.url).toString();
  const lead = { name, email, role, consent, source: form.get("lead_source") || "", at: new Date().toISOString() };

  if (env.LEADS) await env.LEADS.put(`lead:${lead.at}:${email}`, JSON.stringify(lead));

  const send = (payload) =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

  const res = await send({
    from: env.FROM_EMAIL,
    to: [email],
    subject: "Your Leadership Diagnostic Workbook is here",
    html: deliveryHtml(escapeHtml(name), pdfUrl),
    text: deliveryText(name, pdfUrl),
  });
  if (!res.ok) return reply(false, 502, "Email failed");

  if (env.NOTIFY_EMAIL) {
    await send({
      from: env.FROM_EMAIL,
      to: [env.NOTIFY_EMAIL],
      subject: `New workbook request: ${name}`,
      text: `Name: ${name}\nEmail: ${email}\nRole: ${role || "not given"}\nTime: ${lead.at}`,
    }).catch(() => {});
  }
  return reply(true);
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function deliveryText(name, url) {
  return `Hi ${name},

Here's your workbook: ${url}

Most owners read a workbook. The ones who grow work it.
1. Watch Session 2, Diagnostic Mastery, once straight through.
2. Open Exercise 1, Signal or Proof. Use last month's real numbers.
3. Block 20 minutes this week for Exercise 7, the Three-Pile Audit.

The PDF is fillable. Type right into it, save it, and score yourself again in 30 days.

One question for your week: can another manager verify your team's behavior without looking at revenue?

Pause. Reflect. Lead.
Coach Joe
Leadership Pressure Lab
www.leadershippressurelab.com`;
}

function deliveryHtml(name, url) {
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1C2433;line-height:1.55">
  <div style="background:#0F2340;padding:22px 26px;border-bottom:5px solid #C9A24A">
    <div style="color:#fff;font:700 20px Georgia,serif">Leadership Pressure <span style="color:#C9A24A">Lab</span></div>
  </div>
  <div style="padding:26px">
    <p>Hi ${name},</p>
    <p>Here's your workbook.</p>
    <p style="text-align:center;margin:26px 0"><a href="${url}" style="background:#C9A24A;color:#0F2340;font-weight:700;text-decoration:none;padding:14px 26px;border-radius:6px;display:inline-block">Download the Leadership Diagnostic Workbook</a></p>
    <p>Most owners read a workbook. The ones who grow work it. Here's how to get the most from it:</p>
    <ol>
      <li>Watch Session 2, Diagnostic Mastery, once straight through.</li>
      <li>Open Exercise 1, Signal or Proof. Use last month's real numbers.</li>
      <li>Block 20 minutes on your calendar this week for Exercise 7, the Three-Pile Audit.</li>
    </ol>
    <p>The PDF is fillable. Type right into it, save it, and come back to it in 30 days to score yourself again.</p>
    <p>One question to carry into your week: <b>can another manager verify your team's behavior without looking at revenue?</b></p>
    <p>If the answer is no, this workbook will show you how to change that.</p>
    <p>Pause. Reflect. Lead.<br><b>Coach Joe</b><br>Leadership Pressure Lab<br><a href="https://www.leadershippressurelab.com" style="color:#9C7A2C">www.leadershippressurelab.com</a></p>
  </div></div>`;
}
