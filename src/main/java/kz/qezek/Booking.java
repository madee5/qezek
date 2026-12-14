package kz.qezek;

import static kz.qezek.Qezek.*;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.time.*;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@Transactional
@RequestMapping("/api/public")
class Booking {

  final Shops shops;
  final Store store;
  final Messages messages;

  Booking(Shops shops, Store store, Messages messages) {
    this.shops = shops;
    this.store = store;
    this.messages = messages;
  }

  Optional<Shop> lookup(String key) {
    return shops.findByPublicId(key).or(() -> shops.findBySlug(key));
  }

  boolean ready(Shop s) {
    var services = store.all("services", s.id);
    for (var m : store.all("staff", s.id))
      if (m.path("active").asBoolean()) for (var day : m.path("schedule"))
        if (day.path("on").asBoolean()) for (var service : services)
          if (
            service.path("online").asBoolean() &&
            has(m.path("services"), str(service, "id"))
          ) return true;
    return false;
  }

  static boolean has(JsonNode a, String v) {
    for (var x : a) if (x.asText().equals(v)) return true;
    return false;
  }

  boolean open(Shop s) {
    return (
      s.published() &&
      s.active() &&
      !s.account.path("bookingDisabled").asBoolean() &&
      ready(s)
    );
  }

  @GetMapping("/available/{key}")
  boolean available(@PathVariable String key) {
    return lookup(key).isEmpty();
  }

  @GetMapping("/salons/{key}")
  Object salon(@PathVariable String key) {
    return lookup(key).map(this::publicView).orElse(null);
  }

  ObjectNode publicView(Shop s) {
    var settings = s.settings
      .deepCopy()
      .retain(
        "publicId",
        "slug",
        "name",
        "city",
        "address",
        "phone",
        "desc",
        "whatsapp",
        "instagram",
        "telegram",
        "logo",
        "photos",
        "step",
        "notice",
        "horizon",
        "cancelH",
        "autoConfirm",
        "open",
        "close",
        "lang"
      );
    var t = obj(
      "id",
      s.id,
      "settings",
      settings,
      "_open",
      open(s),
      "_published",
      s.published(),
      "_public",
      true,
      "clients",
      List.of(),
      "outbox",
      List.of(),
      "staff",
      List.of(),
      "services",
      List.of(),
      "bookings",
      List.of()
    );
    if (!s.published()) return t;
    if (
      s.settings
        .path("integrations")
        .path("telegram")
        .path("enabled")
        .asBoolean()
    ) {
      String bot = messages.config("TG_BOT_NAME");
      if (bot.matches("[a-zA-Z0-9_]{5,32}")) t.put("bot", bot);
    }
    for (var m : store.all("staff", s.id))
      if (m.path("active").asBoolean()) t.withArray("staff").add(
        m.retain(
          "id",
          "name",
          "role",
          "bio",
          "color",
          "active",
          "photo",
          "schedule",
          "off",
          "services"
        )
      );
    for (var v : store.all("services", s.id))
      if (v.path("online").asBoolean()) t.withArray("services").add(
        v.retain("id", "name", "cat", "desc", "price", "dur", "online")
      );
    for (var b : store.all("bookings", s.id))
      if (
        !Set.of("cancelled", "noshow").contains(str(b, "status")) &&
        str(b, "date").compareTo(today().toString()) >= 0
      ) t.withArray("bookings").add(
        b
          .retain("id", "staffId", "date", "start", "dur")
          .put("status", "confirmed")
      );
    return t;
  }

  static boolean live(JsonNode b) {
    return Set.of("confirmed", "pending").contains(str(b, "status"));
  }

  static int minutes(String time) {
    return LocalTime.parse(time).toSecondOfDay() / 60;
  }

  static ZonedDateTime at(JsonNode b) {
    return LocalDate.parse(required(b, "date"))
      .atStartOfDay(Z)
      .plusMinutes(number(b, "start", 0, 1439));
  }

  void slot(Shop s, ObjectNode b, boolean initial) {
    check(open(s), "closed");
    var v = store.find("services", s.id, required(b, "serviceId"));
    var m = store.find("staff", s.id, required(b, "staffId"));
    check(
      v.path("online").asBoolean() &&
        m.path("active").asBoolean() &&
        has(m.path("services"), str(v, "id")),
      "taken"
    );
    var when = at(b);
    var date = when.toLocalDate();
    int start = b.get("start").asInt(),
      dur = initial ? v.path("dur").asInt() : b.path("dur").asInt();
    check(
      !date.isAfter(today().plusDays(s.settings.path("horizon").asInt(30))) &&
        !when.isBefore(
          ZonedDateTime.now(Z)
            .withSecond(0)
            .withNano(0)
            .plusHours(s.settings.path("notice").asInt(1))
        ),
      "taken"
    );
    var d = m.path("schedule").path(date.getDayOfWeek().getValue() % 7);
    check(
      d.path("on").asBoolean() && !has(m.path("off"), date.toString()),
      "taken"
    );
    int from = minutes(required(d, "from"));
    check(
      start >= from &&
        start + dur <= minutes(required(d, "to")) &&
        (start - from) % s.settings.path("step").asInt(30) == 0,
      "taken"
    );
    if (!str(d, "bf").isEmpty() && !str(d, "bt").isEmpty()) check(
      start >= minutes(str(d, "bt")) || start + dur <= minutes(str(d, "bf")),
      "taken"
    );
    if (initial) b.put("dur", dur).put("price", v.path("price").asInt());
  }

  ObjectNode safe(ObjectNode b) {
    return b
      .deepCopy()
      .retain(
        "id",
        "code",
        "tok",
        "status",
        "date",
        "start",
        "dur",
        "price",
        "staffId",
        "serviceId"
      );
  }

  @PostMapping("/salons/{key}/bookings")
  Object create(@PathVariable String key, @RequestBody ObjectNode p) {
    var s = shops.get(
      lookup(key).orElseThrow(() -> new IllegalArgumentException("closed")).id
    );
    String name = required(p, "name"),
      phone = phone(required(p, "phone"));
    StringBuilder code = new StringBuilder();
    String alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (int i = 0; i < 6; i++) code.append(
      alphabet.charAt(RNG.nextInt(alphabet.length()))
    );
    var b = obj(
      "id",
      "b_" + token(),
      "tok",
      token(),
      "code",
      code.toString(),
      "tenant",
      s.id,
      "date",
      required(p, "date"),
      "start",
      number(p, "start", 0, 1439),
      "staffId",
      required(p, "staffId"),
      "serviceId",
      required(p, "serviceId"),
      "status",
      s.settings.path("autoConfirm").asBoolean(true) ? "confirmed" : "pending",
      "source",
      "online",
      "note",
      str(p, "note"),
      "created",
      System.currentTimeMillis()
    );
    slot(s, b, true);
    var c = store
      .all("clients", s.id)
      .stream()
      .filter(x -> str(x, "phone").equals(phone))
      .findFirst()
      .orElseGet(() ->
        obj(
          "id",
          "c_" + token(),
          "name",
          name,
          "phone",
          phone,
          "note",
          "",
          "created",
          today().toString()
        )
      );
    store.save("clients", s.id, c);
    b.put("clientId", str(c, "id"));
    persist(s, b, "created");
    return safe(b);
  }

  void persist(Shop s, ObjectNode b, String event) {
    store.save("bookings", s.id, b);
    store.audit(
      "online".equals(str(b, "source")) ? "booking" : s.value("login"),
      s.id,
      event + ":" + str(b, "id")
    );
    messages.enqueue(s, b, event);
  }

  @PostMapping("/salons/{key}/find")
  Object find(@PathVariable String key, @RequestBody ObjectNode p) {
    var s = lookup(key).orElseThrow(() ->
      new IllegalArgumentException("missing")
    );
    return store.db
      .query(
        "select b.data from bookings b join clients c on c.tenant=b.tenant and c.id=b.client_id where b.tenant=? and b.data->>'code'=? and c.data->>'phone'=?",
        (r, i) -> safe(parse(r.getString(1))),
        s.id,
        required(p, "code").toUpperCase(Locale.ROOT),
        phone(required(p, "phone"))
      )
      .stream()
      .findFirst()
      .orElse(null);
  }

  @PostMapping("/bookings/{action}")
  Object manage(@PathVariable String action, @RequestBody ObjectNode p) {
    String tok = required(p, "tok");
    var ids = store.db.queryForList(
      "select tenant,id from bookings where data->>'tok'=?",
      tok
    );
    if (ids.isEmpty()) return null;
    Shop s = shops.get((String) ids.getFirst().get("tenant"));
    var b = store.find("bookings", s.id, (String) ids.getFirst().get("id"));
    check(tok.equals(str(b, "tok")), "missing");
    if (action.equals("view")) return obj("b", safe(b), "t", publicView(s));
    check(
      live(b) &&
        at(b).isAfter(
          ZonedDateTime.now(Z).plusHours(s.settings.path("cancelH").asInt(3))
        ),
      "late"
    );
    if (action.equals("cancel")) {
      b.put("status", "cancelled");
      persist(s, b, "cancelled");
    } else {
      check(action.equals("move"), "action");
      b.put("date", required(p, "date"))
        .put("start", number(p, "start", 0, 1439))
        .put("staffId", required(p, "staffId"));
      slot(s, b, false);
      persist(s, b, "moved");
    }
    return safe(b);
  }
}
