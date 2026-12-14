package kz.qezek;

import static kz.qezek.Qezek.*;

import com.fasterxml.jackson.databind.node.*;
import java.net.URI;
import java.net.http.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.core.env.Environment;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

@RestController
class Messages {

  final Store store;
  final Environment env;
  final HttpClient http = HttpClient.newBuilder()
    .connectTimeout(Duration.ofSeconds(4))
    .build();

  Messages(Store store, Environment env) {
    this.store = store;
    this.env = env;
  }

  String config(String key) {
    return env.getProperty(key, "");
  }

  void enqueue(Shop s, ObjectNode b, String event) {
    String id = str(b, "id");
    store.db.update(
      "update message_outbox set status='skipped' where tenant=? and booking=? and status='queued' and event='reminder'",
      s.id,
      id
    );
    var c = store.find("clients", s.id, required(b, "clientId"));
    var service = store.find("services", s.id, str(b, "serviceId"));
    var staff = store.find("staff", s.id, str(b, "staffId"));
    var when = Booking.at(b);
    for (String ch : List.of("whatsapp", "telegram")) {
      if (
        !s.settings.path("integrations").path(ch).path("enabled").asBoolean()
      ) continue;
      String owner = str(
        s.settings.path("integrations").path("telegram"),
        "owner_chat_id"
      );
      if (
        ch.equals("telegram") &&
        event.equals("created") &&
        owner.matches("-?[0-9]{1,20}")
      ) {
        store.db.update(
          "insert into message_outbox(tenant,booking,channel,event,recipient,body,due) values(?,?,?,?,?,?,now())",
          s.id,
          id,
          ch,
          "owner",
          owner,
          "Новая запись " +
            str(b, "code") +
            " · " +
            when.toLocalDate() +
            " " +
            when.toLocalTime() +
            " · " +
            str(service, "name")
        );
      }
      for (String ev : List.of(event, "reminder")) {
        if (ev.equals("updated")) continue;
        Instant due = Instant.now();
        if (ev.equals("reminder")) {
          due = when.minusHours(2).toInstant();
          if (!Booking.live(b) || due.isBefore(Instant.now())) continue;
        }
        String body = s.settings
          .path("templates")
          .path(ev)
          .asText("QEZEK " + ev + " {date} {time} {link}")
          .replace("{name}", str(c, "name"))
          .replace("{salon}", str(s.settings, "name"))
          .replace("{address}", str(s.settings, "address"))
          .replace("{date}", str(b, "date"))
          .replace("{time}", when.toLocalTime().toString())
          .replace("{master}", str(staff, "name"))
          .replace("{service}", str(service, "name"))
          .replace("{code}", str(b, "code"))
          .replace(
            "{link}",
            config("PUBLIC_URL") + "/book.html#m-" + str(b, "tok")
          );
        store.db.update(
          "insert into message_outbox(tenant,booking,channel,event,recipient,body,due) values(?,?,?,?,?,?,?)",
          s.id,
          id,
          ch,
          ev,
          str(c, "phone"),
          body,
          Timestamp.from(due)
        );
      }
    }
  }

  @PostMapping("/api/public/telegram")
  void bind(
    @RequestHeader("X-Telegram-Bot-Api-Secret-Token") String secret,
    @RequestBody ObjectNode update
  ) {
    check(
      !secret.isBlank() && secret.equals(config("TG_WEBHOOK_SECRET")),
      "forbidden"
    );
    var msg = update.path("message");
    String command = str(msg, "text");
    if (
      !command.matches("/start [a-f0-9]{32}") ||
      !"private".equals(str(msg.path("chat"), "type"))
    ) return;
    store.db.update(
      "insert into telegram_chats select tenant,client_id,? from bookings where data->>'tok'=? on conflict(tenant,client) do update set chat=excluded.chat",
      required(msg.path("chat"), "id"),
      command.substring(7)
    );
  }

  @Scheduled(fixedDelay = 5000)
  @Transactional
  public void send() {
    store.db.update("delete from refresh_tokens where expires<now()");
    var rows = store.db.queryForList(
      "select * from message_outbox where status='queued' and due<=now() order by due limit 1 for update skip locked"
    );
    if (rows.isEmpty()) return;
    var r = rows.getFirst();
    String body = (String) r.get("body");
    try {
      String url;
      ObjectNode data;
      if ("telegram".equals(r.get("channel"))) {
        String chat = "owner".equals(r.get("event"))
          ? (String) r.get("recipient")
          : store.db.queryForObject(
              "select c.chat from telegram_chats c join bookings b on b.tenant=c.tenant and b.client_id=c.client where b.tenant=? and b.id=?",
              String.class,
              r.get("tenant"),
              r.get("booking")
            );
        check(!config("TG_BOT_TOKEN").isBlank(), "disabled");
        url =
          "https://api.telegram.org/bot" +
          config("TG_BOT_TOKEN") +
          "/sendMessage";
        data = obj("chat_id", chat, "text", body);
      } else {
        check(
          !config("WA_TOKEN").isBlank() &&
            !config("WA_PHONE_NUMBER_ID").isBlank(),
          "disabled"
        );
        url =
          "https://graph.facebook.com/" +
          config("WA_VERSION") +
          "/" +
          config("WA_PHONE_NUMBER_ID") +
          "/messages";
        data = obj(
          "messaging_product",
          "whatsapp",
          "to",
          r.get("recipient"),
          "type",
          "text",
          "text",
          obj("body", body)
        );
        String template = config(
          "WA_TEMPLATE_" + r.get("event").toString().toUpperCase(Locale.ROOT)
        );
        if (!template.isBlank()) {
          data.remove("text");
          data.put("type", "template");
          data.set(
            "template",
            obj(
              "name",
              template,
              "language",
              obj("code", "ru"),
              "components",
              List.of(
                obj(
                  "type",
                  "body",
                  "parameters",
                  List.of(obj("type", "text", "text", body))
                )
              )
            )
          );
        }
      }
      var req = HttpRequest.newBuilder(URI.create(url))
        .timeout(Duration.ofSeconds(6))
        .header("Content-Type", "application/json");
      if ("whatsapp".equals(r.get("channel"))) req.header(
        "Authorization",
        "Bearer " + config("WA_TOKEN")
      );
      int status = http
        .send(
          req
            .POST(HttpRequest.BodyPublishers.ofString(data.toString()))
            .build(),
          HttpResponse.BodyHandlers.discarding()
        )
        .statusCode();
      check(status >= 200 && status < 300, "provider");
      store.db.update(
        "update message_outbox set status='sent' where id=?",
        r.get("id")
      );
    } catch (Exception e) {
      if (e instanceof InterruptedException) Thread.currentThread().interrupt();
      store.db.update(
        "update message_outbox set attempts=attempts+1,due=now()+interval '1 minute',status=case when attempts>=4 then 'failed' else 'queued' end where id=?",
        r.get("id")
      );
    }
  }
}
