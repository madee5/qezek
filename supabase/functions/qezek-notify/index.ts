// QEZEK — отправка уведомлений из очереди message_outbox (Supabase Edge Function, Deno).
// Деплой:   supabase functions deploy qezek-notify --no-verify-jwt
// Секреты:  supabase secrets set CRON_SECRET=... WA_TOKEN=... WA_PHONE_NUMBER_ID=... TG_BOT_TOKEN=... TG_WEBHOOK_SECRET=...
//           (необязательно) WA_TEMPLATE_CREATED=booking_created WA_TEMPLATE_REMINDER=booking_reminder ...
// Маршруты: POST /qezek-notify/process   — обработать очередь (вызывает pg_cron раз в минуту, заголовок x-cron-secret)
//           POST /qezek-notify/telegram  — webhook Telegram-бота (/start <токен записи> привязывает чат клиента)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const env = (k: string) => Deno.env.get(k) ?? "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

const DEFAULT_TPL: Record<string, string> = {
  created: "Здравствуйте, {name}! Вы записаны в {salon} на {date} в {time}: {service}, мастер {master}. Код записи {code}. Отменить или перенести: {link}",
  cancelled: "{name}, ваша запись в {salon} на {date} в {time} отменена.",
  moved: "{name}, ваша запись перенесена на {date} в {time}, мастер {master}. Код {code}.",
  reminder: "Напоминаем: сегодня в {time} вас ждёт {master} в {salon}, {address}.",
  owner_new: "Новая онлайн-запись: {name}, {phone} — {service}, {date} {time}, мастер {master}.",
};
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const PUBLIC_BASE = env("PUBLIC_BOOKING_BASE") || "https://qezek.kz/book.html";

async function context(bookingId: string) {
  const { data: b } = await db.from("bookings").select("*").eq("id", bookingId).single();
  if (!b) return null;
  const [{ data: t }, { data: c }, { data: m }, { data: s }] = await Promise.all([
    db.from("tenants").select("*").eq("id", b.tenant_id).single(),
    db.from("clients").select("*").eq("id", b.client_id).maybeSingle(),
    db.from("staff").select("name").eq("id", b.staff_id).maybeSingle(),
    db.from("services").select("name").eq("id", b.service_id).maybeSingle(),
  ]);
  const date = new Date(b.date + "T00:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  const vars: Record<string, string> = {
    name: c?.name ?? "", phone: c?.phone ? "+" + c.phone : "", salon: t?.name ?? "", date, time: hm(b.start_min),
    service: s?.name ?? "", master: m?.name ?? "", code: b.code, address: t?.address ?? "",
    link: `${PUBLIC_BASE}#m-${b.manage_token}`,
  };
  return { b, t, c, vars };
}
const render = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

async function sendWhatsApp(to: string, text: string, event: string, v: Record<string, string>) {
  // Вне 24-часового окна WhatsApp принимает только одобренные шаблоны (Meta Business Manager).
  const tpl = env("WA_TEMPLATE_" + event.toUpperCase());
  const body = tpl
    ? { messaging_product: "whatsapp", to, type: "template", template: { name: tpl, language: { code: "ru" },
        components: [{ type: "body", parameters: ["name", "salon", "date", "time", "service", "master", "code", "link"].map((k) => ({ type: "text", text: v[k] || "-" })) }] } }
    : { messaging_product: "whatsapp", to, type: "text", text: { body: text } };
  const r = await fetch(`https://graph.facebook.com/v20.0/${env("WA_PHONE_NUMBER_ID")}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${env("WA_TOKEN")}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`whatsapp ${r.status}: ${await r.text()}`);
}
async function sendTelegram(chatId: string | number, text: string) {
  const r = await fetch(`https://api.telegram.org/bot${env("TG_BOT_TOKEN")}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!r.ok) throw new Error(`telegram ${r.status}: ${await r.text()}`);
}

async function processQueue() {
  const { data: rows } = await db.from("message_outbox").select("*")
    .eq("status", "queued").lte("send_after", new Date().toISOString()).order("created_at").limit(50);
  let sent = 0;
  for (const row of rows ?? []) {
    // захват строки, чтобы два воркера не отправили дважды
    const { data: claimed } = await db.from("message_outbox").update({ status: "sending", attempts: row.attempts + 1 })
      .eq("id", row.id).eq("status", "queued").select().maybeSingle();
    if (!claimed) continue;
    try {
      const ctx = row.booking_id ? await context(row.booking_id) : null;
      if (!ctx) throw new Error("booking not found");
      const tpl = ctx.t?.settings?.templates?.[row.event] || DEFAULT_TPL[row.event];
      const text = row.body || render(tpl, ctx.vars);
      if (row.channel === "whatsapp") {
        if (!env("WA_TOKEN") || !ctx.c?.phone) { await mark(row.id, "skipped", "no token or phone"); continue; }
        await sendWhatsApp(ctx.c.phone, text, row.event, ctx.vars);
      } else {
        const chat = row.recipient || ctx.c?.tg_chat_id;
        if (!env("TG_BOT_TOKEN") || !chat) { await mark(row.id, "skipped", "no bot token or chat"); continue; }
        await sendTelegram(chat, text);
      }
      await db.from("message_outbox").update({ status: "sent", sent_at: new Date().toISOString(), body: text, last_error: null }).eq("id", row.id);
      sent++;
    } catch (e) {
      const retry = row.attempts + 1 < 5;
      await db.from("message_outbox").update({
        status: retry ? "queued" : "failed", last_error: String(e).slice(0, 500),
        send_after: new Date(Date.now() + 60_000 * 2 ** row.attempts).toISOString(),
      }).eq("id", row.id);
    }
  }
  return sent;
}
const mark = (id: string, status: string, err: string) => db.from("message_outbox").update({ status, last_error: err }).eq("id", id);

async function telegramWebhook(update: any) {
  const msg = update?.message;
  const text: string = msg?.text ?? "";
  const m = text.match(/^\/start\s+([a-f0-9]{32})$/);
  if (!m) { if (msg) await sendTelegram(msg.chat.id, "Откройте ссылку из подтверждения записи, чтобы получать уведомления."); return; }
  const { data: b } = await db.from("bookings").select("client_id").eq("manage_token", m[1]).maybeSingle();
  if (!b?.client_id) { await sendTelegram(msg.chat.id, "Запись не найдена."); return; }
  await db.from("clients").update({ tg_chat_id: msg.chat.id }).eq("id", b.client_id);
  await sendTelegram(msg.chat.id, "Готово! Напоминания о записи будут приходить сюда.");
}

Deno.serve(async (req) => {
  const path = new URL(req.url).pathname;
  if (req.method !== "POST") return new Response("ok");
  if (path.endsWith("/process")) {
    if (req.headers.get("x-cron-secret") !== env("CRON_SECRET")) return new Response("forbidden", { status: 403 });
    return Response.json({ sent: await processQueue() });
  }
  if (path.endsWith("/telegram")) {
    if (req.headers.get("x-telegram-bot-api-secret-token") !== env("TG_WEBHOOK_SECRET")) return new Response("forbidden", { status: 403 });
    await telegramWebhook(await req.json());
    return new Response("ok");
  }
  return new Response("not found", { status: 404 });
});
