(() => {
  const Q = window.QZ;
  let session = null,
    cache = null,
    refreshing = null,
    tail = Promise.resolve(),
    writing = 0;
  const fire = (name, detail) =>
    dispatchEvent(new CustomEvent(name, { detail }));
  async function request(path, body, auth = true, retry = true) {
    const headers = { "X-Qezek": "1" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && session) headers.Authorization = "Bearer " + session.jwt;
    let r;
    try {
      r = await fetch("/api/" + path, {
        method: body === undefined ? "GET" : "POST",
        headers,
        body: JSON.stringify(body),
        cache: "no-store",
      });
    } catch {
      throw Error("net");
    }
    if (r.status === 401 && auth && retry) {
      const old = session?.account?.tenantId;
      await refresh();
      if (session && old === session.account?.tenantId)
        return request(path, body, true, false);
      location.reload();
      throw Error("expired");
    }
    const data = await r.text(),
      value = data ? JSON.parse(data) : null;
    if (!r.ok)
      throw Error(
        r.status === 401 ? "bad_credentials" : value?.error || "error",
      );
    return value;
  }
  const pub = (path, body) => request("public/" + path, body, false);
  function refresh() {
    if (!refreshing)
      refreshing = request("auth/refresh", {}, false)
        .then((x) => (session = x))
        .catch((e) => {
          session = null;
          if (e.message !== "bad_credentials" && e.message !== "blocked")
            throw e;
        })
        .finally(() => (refreshing = null));
    return refreshing;
  }
  Q.ready = /^\/(admin(?:\.html|\/)|super(?:\.html|-admin\/))/.test(
    location.pathname,
  )
    ? refresh()
    : Promise.resolve();
  async function login(login, password, platform = false) {
    session = await request("auth/login", { login, password, platform }, false);
    return session.account || true;
  }
  async function logout() {
    session = null;
    cache = null;
    await request("auth/logout", {}, false);
  }
  const account = () => session?.account;
  const shape = (t) => {
    t.settings = Q._blankSettings(t.settings);
    t.settings.templates = { ...Q.defaultTemplates, ...t.settings.templates };
    return t;
  };
  Q.store = {
    kind: "rest",
    load: (id) => (cache?.id === id ? cache : null),
    current: () => account()?.tenantId,
    save() {},
    setCurrent() {},
    registry: () =>
      cache ? [{ id: cache.id, ...cache.settings, role: "owner" }] : [],
    slugFree: () => true,
  };
  async function load(poll = false) {
    const x = await request("shop");
    if (poll && writing) return;
    if (
      poll &&
      (account().access !== x.account.access ||
        account().mustChange !== x.account.mustChange)
    ) {
      location.reload();
      return;
    }
    const t = shape(x.t);
    if (
      poll &&
      JSON.stringify(cache) === JSON.stringify(t) &&
      JSON.stringify(account()) === JSON.stringify(x.account)
    )
      return;
    session.account = x.account;
    cache = t;
    if (poll) fire("qz:data");
  }
  Q.backend = {
    async boot() {
      await Q.ready;
      if (!account()) return "login";
      if (!account().mustChange) {
        await load();
        setInterval(async () => {
          if (
            !writing &&
            !document.hidden &&
            !document.querySelector("#pf") &&
            account()?.profile === "COMPLETED" &&
            !document.querySelector("input:focus,textarea:focus,select:focus")
          ) {
            try {
              await load(true);
            } catch (e) {
              if (["blocked", "revoked", "must_change"].includes(e.message))
                location.reload();
            }
          }
        }, 15000);
      }
      return "ok";
    },
    open: () => load(),
  };
  const write = async (action, body = {}) => {
    const a = await request("shop/" + action, {
      tenant: account().tenantId,
      ...body,
    });
    session.account = a;
    return a;
  };
  Q.remote = (kind, t, p) => {
    const body = structuredClone({ ...p, tenant: t.id });
    if (kind === "settings") body.settings = structuredClone(t.settings);
    if (kind === "service")
      body.assigned = t.staff
        .filter((m) => m.services.includes(p.service.id))
        .map((m) => m.id);
    writing++;
    tail = tail
      .then(() => write(kind, body))
      .catch(async (e) => {
        fire("qz:remote-error", { kind, message: e.message });
        try {
          await load();
          fire("qz:data");
        } catch {}
      })
      .finally(() => writing--);
    return tail;
  };
  Q.flush = () => tail;
  Q.auth = {
    role: () => "owner",
    signOut: logout,
    session: async () => session,
  };
  Q.account = {
    login,
    logout,
    session: account,
    current: account,
    async changePassword(password) {
      session = await request("shop/password", { password });
      return account();
    },
    async saveStep(tenant, step) {
      await tail;
      return write("step", { tenant, step });
    },
    async completeSetup() {
      await tail;
      return write("complete");
    },
    async publish() {
      await tail;
      return write("publish");
    },
    unpublish: () => write("unpublish"),
    async onlineStatus() {
      const x = await request("shop/online");
      return { ...x, bookingUrl: Q.publicUrl(x.publicId) };
    },
  };
  const shop = (id, action, p) =>
    request("platform/shops/" + encodeURIComponent(id) + "/" + action, p);
  Q.platform = {
    superLogin: (l, p) => login(l, p, true),
    superSession: () => !!session?.platform,
    superLogout: logout,
    async list() {
      return (await request("platform/shops")).map((x) => ({
        ...x,
        t: shape(x.t),
      }));
    },
    async get(id) {
      return (await this.list()).find((x) => x.t.id === id);
    },
    async createShop(p) {
      const x = await request("platform/shops", p);
      return { ...x, bookingUrl: Q.publicUrl(x.publicId) };
    },
    addPayment: (id, p) => shop(id, "payment", p),
    setAccess: (id, mode, note) => shop(id, "access", { mode, note }),
    setBookingDisabled: (id, disabled, note) =>
      shop(id, "booking", { disabled, note }),
    async resetPassword(id) {
      return (await shop(id, "reset", {})).password;
    },
    leads: () => request("platform/leads"),
    addLead: (p) => pub("leads", p),
    setLead: (id, status) =>
      request("platform/leads/" + encodeURIComponent(id), { status }),
    demoAccounts: () => [],
  };
  const salon = (key) => pub("salons/" + encodeURIComponent(key));
  function put(t, b) {
    if (!b) return null;
    t.bookings = t.bookings.filter((x) => x.id !== b.id);
    t.bookings.push(b);
    return b;
  }
  const endpoint = (t) => "salons/" + encodeURIComponent(t.settings.publicId);
  Q.api = {
    salon,
    slugFree: (key) => pub("available/" + encodeURIComponent(key)),
    async refresh(t) {
      const n = await salon(t.settings.publicId);
      if (!n) return t;
      t.bookings.filter((b) => b.tok).forEach((b) => put(n, b));
      return n;
    },
    async byToken(tok) {
      const r = await pub("bookings/view", { tok });
      if (r) put(r.t, r.b);
      return r;
    },
    async findByCode(t, code, phone) {
      return put(t, await pub(endpoint(t) + "/find", { code, phone }));
    },
    async create(t, p) {
      return put(t, await pub(endpoint(t) + "/bookings", p));
    },
    async cancel(t, b) {
      return put(t, await pub("bookings/cancel", { tok: b.tok }));
    },
    async move(t, b, p) {
      return put(t, await pub("bookings/move", { tok: b.tok, ...p }));
    },
  };
})();
