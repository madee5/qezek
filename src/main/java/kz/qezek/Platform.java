package kz.qezek;

import static kz.qezek.Qezek.*;

import com.fasterxml.jackson.databind.node.*;
import java.time.*;
import java.util.*;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
@Transactional
class Platform {

  final Shops shops;
  final Store store;
  final Auth auth;

  Platform(Shops shops, Store store, Auth auth) {
    this.shops = shops;
    this.store = store;
    this.auth = auth;
  }

  void audit(String id, String action) {
    store.audit(
      SecurityContextHolder.getContext().getAuthentication().getName(),
      id,
      action
    );
  }

  @GetMapping("/api/platform/shops")
  List<?> list() {
    return shops
      .findAll()
      .stream()
      .sorted(Comparator.comparing((Shop s) -> s.value("num")).reversed())
      .map(s -> obj("acc", s.account, "t", store.view(s, true)))
      .toList();
  }

  @PostMapping("/api/platform/shops")
  Object create(@RequestBody ObjectNode p) {
    String num = "%06d".formatted(
      store.db.queryForObject("select nextval('shop_number')", Long.class)
    );
    String login = "barber_" + num,
      password = "Qz9!" + token().substring(0, 14);
    var s = new Shop();
    s.id = "t_" + token();
    s.publicId = "q" + token().substring(0, 5);
    s.slug = "barber-" + num;
    s.settings = obj(
      "publicId",
      s.publicId,
      "slug",
      s.slug,
      "name",
      "",
      "city",
      "",
      "phone",
      "",
      "plan",
      "pro",
      "step",
      30,
      "notice",
      1,
      "horizon",
      30,
      "cancelH",
      3,
      "autoConfirm",
      true,
      "open",
      "09:00",
      "close",
      "21:00"
    );
    s.account = obj(
      "tenantId",
      s.id,
      "login",
      login,
      "num",
      num,
      "role",
      "SHOP_ADMIN",
      "mustChange",
      true,
      "createdAt",
      now(),
      "profile",
      "NOT_COMPLETED",
      "setupStep",
      0,
      "pub",
      "DRAFT",
      "access",
      "FULL_ACCESS",
      "bookingDisabled",
      false
    );
    s.log("account", "FULL_ACCESS", "");
    payment(s, p, true);
    shops.saveAndFlush(s);
    store.db.update(
      "insert into users(login,hash,tenant) values(?,?,?)",
      login,
      Auth.encoder.encode(password),
      s.id
    );
    audit(s.id, "create");
    return obj(
      "tenantId",
      s.id,
      "login",
      login,
      "num",
      num,
      "password",
      password,
      "subEnd",
      s.value("subEnd"),
      "publicId",
      s.publicId
    );
  }

  void payment(Shop s, ObjectNode p, boolean first) {
    int months = number(p, "months", 1, 120);
    LocalDate from =
      first && !str(p, "start").isEmpty()
        ? LocalDate.parse(str(p, "start"))
        : today();
    if (!first && s.value("subEnd").compareTo(from.toString()) > 0) from =
      LocalDate.parse(s.value("subEnd"));
    else s.account.put("subStart", from.toString());
    String to = from.plusMonths(months).toString();
    s.account
      .withArray("payments")
      .insert(
        0,
        obj(
          "id",
          token(),
          "ts",
          now(),
          "amount",
          number(p, "amount", 0, Integer.MAX_VALUE),
          "method",
          required(p, "method"),
          "months",
          months,
          "from",
          from.toString(),
          "to",
          to,
          "comment",
          str(p, "comment")
        )
      );
    s.log("subEnd", to, str(p, "comment"));
    s.account.put("subEnd", to);
  }

  @PostMapping("/api/platform/shops/{id}/{action}")
  Object update(
    @PathVariable String id,
    @PathVariable String action,
    @RequestBody ObjectNode p
  ) {
    Shop s = shops.get(id);
    audit(id, action);
    String note = str(p, "note");
    switch (action) {
      case "payment" -> payment(s, p, false);
      case "access" -> {
        String mode = required(p, "mode");
        check(
          Set.of("FULL_ACCESS", "BLOCKED", "READ_ONLY").contains(mode),
          "access"
        );
        s.log("access", mode, note);
        s.account.put("access", mode);
        if (mode.equals("BLOCKED")) {
          store.db.update(
            "update users set version=version+1 where tenant=?",
            id
          );
          store.db.update(
            "delete from refresh_tokens where login=?",
            s.value("login")
          );
        }
      }
      case "booking" -> {
        boolean disabled = p.path("disabled").asBoolean();
        s.log("bookingDisabled", String.valueOf(disabled), note);
        s.account.put("bookingDisabled", disabled);
      }
      case "reset" -> {
        String password = "Qz9!" + token().substring(0, 14);
        auth.change(s, password, true);
        return obj("password", password);
      }
      default -> throw new IllegalArgumentException("action");
    }
    return s.account;
  }

  @PostMapping("/api/public/leads")
  void lead(@RequestBody ObjectNode p) {
    String id = token();
    String plan = required(p, "planKey");
    String label = switch (plan) {
      case "start" -> "Старт";
      case "net" -> "Сеть";
      default -> "Салон";
    };
    var lead = obj(
      "id",
      id,
      "status",
      "new",
      "ts",
      now(),
      "salon",
      required(p, "salon"),
      "name",
      required(p, "name"),
      "phone",
      phone(required(p, "phone")),
      "city",
      str(p, "city"),
      "planKey",
      plan,
      "plan",
      label,
      "comment",
      str(p, "comment")
    );
    store.db.update(
      "insert into leads values(?,?::jsonb)",
      id,
      lead.toString()
    );
  }

  @GetMapping("/api/platform/leads")
  List<?> leads() {
    return store.db.query(
      "select data from leads order by data->>'ts' desc",
      (r, i) -> parse(r.getString(1))
    );
  }

  @PostMapping("/api/platform/leads/{id}")
  void status(@PathVariable String id, @RequestBody ObjectNode p) {
    String v = required(p, "status");
    check(
      Set.of("new", "contacted", "converted", "rejected").contains(v),
      "status"
    );
    check(
      store.db.update(
        "update leads set data=jsonb_set(data,'{status}',to_jsonb(?::text)) where id=?",
        v,
        id
      ) == 1,
      "missing"
    );
    audit(null, "lead:" + id + ":" + v);
  }
}
