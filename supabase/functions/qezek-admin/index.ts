// QEZEK — действия суперадминистратора, которым нужен служебный ключ Supabase (Auth Admin API).
// Деплой: supabase functions deploy qezek-admin
// Вызов из super.html: supabase.functions.invoke('qezek-admin', { body: { action, ... } }) — с JWT суперадмина.
//   create_shop    { amount, method: 'transfer'|'cash', months, start?, comment? } → { tenantId, num, login, password, subEnd }
//   reset_password { tenantId } → { password }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LOGIN_DOMAIN = Deno.env.get("SHOP_LOGIN_DOMAIN") || "shop.qezek.kz"; // логин barber_000126 → barber_000126@shop.qezek.kz
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

function tempPassword() {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint8Array(10));
  const s = [...r].map((x) => a[x % a.length]).join("");
  return `${s.slice(0, 4)}-${s.slice(4, 7)}-${s.slice(7)}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    // 1) кто вызывает: только суперадминистратор
    const caller = createClient(URL_, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: me } = await caller.auth.getUser();
    const { data: isSa } = await caller.rpc("is_superadmin");
    if (!me?.user || !isSa) return json({ error: "forbidden" }, 403);

    const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
    const body = await req.json();

    if (body.action === "create_shop") {
      const amount = Math.max(0, Math.round(+body.amount || 0));
      const months = [1, 3, 6, 12].includes(+body.months) ? +body.months : 1;
      const method = body.method === "cash" ? "cash" : "transfer";
      const { data: num, error: e1 } = await admin.rpc("sa_next_num");
      if (e1) throw e1;
      const login = "barber_" + String(num).padStart(6, "0");
      const password = tempPassword();
      // 2) пользователь Auth без письма: email служебный, подтверждён сразу
      const { data: u, error: e2 } = await admin.auth.admin.createUser({
        email: `${login}@${LOGIN_DOMAIN}`, password, email_confirm: true, user_metadata: { login, role: "SHOP_ADMIN" },
      });
      if (e2) throw e2;
      // 3) салон, учётная запись, роль, первая оплата — одной транзакцией в базе
      const { data: shop, error: e3 } = await admin.rpc("sa_create_shop", {
        p_num: num, p_user: u.user.id, p_login: login, p_amount: amount, p_method: method, p_months: months,
        p_start: body.start || null, p_comment: body.comment || null, p_actor: me.user.id,
      });
      if (e3) { await admin.auth.admin.deleteUser(u.user.id); throw e3; }
      return json({ tenantId: shop.tenant_id, num: shop.num, login, password, subEnd: shop.sub_end, publicId: shop.public_id });
    }

    if (body.action === "reset_password") {
      const { data: acc, error } = await admin.from("shop_accounts").select("user_id").eq("tenant_id", body.tenantId).single();
      if (error) throw error;
      const password = tempPassword();
      const { error: e2 } = await admin.auth.admin.updateUserById(acc.user_id, { password });
      if (e2) throw e2;
      await admin.rpc("sa_mark_password_reset", { p_tenant: body.tenantId, p_actor: me.user.id });
      return json({ password });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
