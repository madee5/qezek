package kz.qezek;

import static kz.qezek.Qezek.*;

import com.fasterxml.jackson.databind.node.*;
import jakarta.servlet.http.HttpServletResponse;
import java.util.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@Transactional
@RequestMapping("/api/shop")
class Admin {

  final Shops shops;
  final Store store;
  final Booking booking;
  final Auth auth;

  Admin(Shops shops, Store store, Booking booking, Auth auth) {
    this.shops = shops;
    this.store = store;
    this.booking = booking;
    this.auth = auth;
  }

  Shop current(Jwt jwt, boolean password) {
    var s = shops.get(jwt.getClaimAsString("tenant"));
    check(
      store.db.queryForObject(
        "select version from users where tenant=?",
        Integer.class,
        s.id
      ) == Integer.parseInt(jwt.getClaimAsString("rev")),
      "revoked"
    );
    check(!s.value("access").equals("BLOCKED"), "blocked");
    check(password || !s.account.path("mustChange").asBoolean(), "must_change");
    return s;
  }

  @PostMapping("/password")
  Object password(
    @AuthenticationPrincipal Jwt jwt,
    @RequestBody ObjectNode body,
    HttpServletResponse res
  ) {
    var s = current(jwt, true);
    auth.change(s, required(body, "password"), false);
    return auth.issue(s.value("login"), res, false, null);
  }

  @GetMapping
  Object load(@AuthenticationPrincipal Jwt jwt) {
    var s = current(jwt, false);
    return obj("account", s.account, "t", store.view(s, false));
  }

  @GetMapping("/online")
  Object online(@AuthenticationPrincipal Jwt jwt) {
    var s = current(jwt, false);
    return obj(
      "publicId",
      s.publicId,
      "barbershopId",
      Integer.parseInt(s.value("num")),
      "profileStatus",
      s.value("profile"),
      "publicationStatus",
      s.value("pub"),
      "subscriptionStatus",
      s.active() ? "ACTIVE" : "EXPIRED",
      "publishedAt",
      s.value("publishedAt"),
      "onlineBookingEnabled",
      !s.account.path("bookingDisabled").asBoolean(),
      "bookingAvailable",
      booking.open(s)
    );
  }

  @PostMapping("/{action}")
  Object write(
    @AuthenticationPrincipal Jwt jwt,
    @PathVariable String action,
    @RequestBody ObjectNode p
  ) {
    var s = current(jwt, false);
    s.writable();
    check(s.id.equals(str(p, "tenant")), "tenant");
    store.audit(jwt.getSubject(), s.id, action);
    switch (action) {
      case "settings" -> {
        var x = data(p, "settings");
        for (String field : List.of(
          "name",
          "city",
          "address",
          "phone",
          "owner",
          "whatsapp",
          "instagram",
          "telegram",
          "logo",
          "photos",
          "desc",
          "open",
          "close",
          "step",
          "notice",
          "horizon",
          "cancelH",
          "autoConfirm",
          "lang",
          "templates",
          "integrations"
        ))
          if (x.hasNonNull(field)) s.settings.set(field, x.get(field));
        number(s.settings, "step", 1, 720);
        number(s.settings, "horizon", 1, 730);
        number(s.settings, "notice", 0, 720);
        number(s.settings, "cancelH", 0, 720);
      }
      case "step" -> s.account.put("setupStep", number(p, "step", 0, 4));
      case "complete", "publish" -> {
        for (String key : List.of("name", "owner", "city", "address", "phone"))
          required(s.settings, key);
        phone(str(s.settings, "phone"));
        check(booking.ready(s), "incomplete");
        s.account.put("profile", "COMPLETED").put("setupStep", 4);
        if (s.value("setupCompletedAt").isEmpty()) s.account.put(
          "setupCompletedAt",
          now()
        );
        if (action.equals("publish")) {
          check(s.active(), "expired");
          s.account.put("pub", "PUBLISHED").put("publishedAt", now());
        }
      }
      case "unpublish" -> s.account.put("pub", "DRAFT");
      case "client" -> client(s, data(p, "client"));
      case "staff" -> {
        var m = data(p, "staff");
        required(m, "name");
        check(
          m.path("schedule").size() == 7 && m.path("services").isArray(),
          "schedule"
        );
        for (var d : m.path("schedule"))
          if (d.path("on").asBoolean()) {
            check(
              Booking.minutes(required(d, "from")) <
                Booking.minutes(required(d, "to")),
              "schedule"
            );
            if (!str(d, "bf").isEmpty() && !str(d, "bt").isEmpty()) check(
              Booking.minutes(str(d, "bf")) < Booking.minutes(str(d, "bt")),
              "break"
            );
          }
        store.save("staff", s.id, m);
      }
      case "removeStaff" -> store.db.update(
        "delete from staff where tenant=? and id=?",
        s.id,
        required(p, "id")
      );
      case "service", "removeService" -> {
        String id;
        if (action.equals("service")) {
          var v = data(p, "service");
          id = required(v, "id");
          required(v, "name");
          number(v, "dur", 1, 1440);
          number(v, "price", 0, Integer.MAX_VALUE);
          store.save("services", s.id, v);
        } else {
          id = required(p, "id");
          store.db.update(
            "delete from services where tenant=? and id=?",
            s.id,
            id
          );
        }
        for (var m : store.all("staff", s.id)) {
          var links = m.withArray("services");
          for (int i = links.size() - 1; i >= 0; i--) if (
            id.equals(links.get(i).asText())
          ) links.remove(i);
          if (
            action.equals("service") &&
            Booking.has(p.path("assigned"), str(m, "id"))
          ) links.add(id);
          store.save("staff", s.id, m);
        }
      }
      case "booking" -> {
        if (p.hasNonNull("client")) client(s, data(p, "client"));
        var b = data(p, "booking");
        Booking.at(b);
        check(
          number(b, "start", 0, 1439) + number(b, "dur", 1, 1440) <= 1440,
          "duration"
        );
        check(
          Set.of(
            "confirmed",
            "pending",
            "cancelled",
            "done",
            "noshow"
          ).contains(required(b, "status")),
          "status"
        );
        check(
          required(b, "tok").matches("[a-f0-9]{32}") &&
            required(b, "code").matches("[A-Z2-9]{6}"),
          "code"
        );
        for (String key : List.of("staffId", "serviceId", "clientId"))
          required(b, key);
        var old = store
          .all("bookings", s.id)
          .stream()
          .filter(x -> str(b, "id").equals(str(x, "id")))
          .findFirst();
        String event = "created";
        if (old.isPresent()) {
          var prev = old.get();
          check(str(b, "tok").equals(str(prev, "tok")), "conflict");
          event =
            !Booking.at(prev).equals(Booking.at(b)) ||
            !str(b, "staffId").equals(str(prev, "staffId"))
              ? "moved"
              : "updated";
        }
        if (str(b, "status").equals("cancelled")) event = "cancelled";
        booking.persist(s, b, event);
      }
      default -> throw new IllegalArgumentException("action");
    }
    return s.account;
  }

  ObjectNode data(ObjectNode p, String key) {
    check(p.path(key).isObject(), "invalid");
    return (ObjectNode) p.get(key);
  }

  void client(Shop s, ObjectNode c) {
    required(c, "name");
    if (!str(c, "phone").isEmpty()) c.put("phone", phone(str(c, "phone")));
    store.save("clients", s.id, c);
  }
}
