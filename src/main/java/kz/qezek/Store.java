package kz.qezek;

import static kz.qezek.Qezek.*;

import com.fasterxml.jackson.databind.node.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
class Store {

  final JdbcTemplate db;

  Store(JdbcTemplate db) {
    this.db = db;
  }

  // Table names are constants chosen by the service, never request parameters.
  List<ObjectNode> all(String table, String tenant) {
    return db.query(
      "select data from " + table + " where tenant=? order by id",
      (r, i) -> parse(r.getString(1)),
      tenant
    );
  }

  ObjectNode find(String table, String tenant, String id) {
    return db
      .query(
        "select data from " + table + " where tenant=? and id=?",
        (r, i) -> parse(r.getString(1)),
        tenant,
        id
      )
      .stream()
      .findFirst()
      .orElseThrow(() -> new IllegalArgumentException("missing_" + table));
  }

  void save(String table, String tenant, ObjectNode row) {
    String id = required(row, "id");
    check(id.matches("[a-zA-Z0-9_-]{1,80}"), "id");
    db.update(
      "insert into " +
        table +
        "(tenant,id,data) values(?,?,?::jsonb) on conflict(tenant,id) do update set data=excluded.data",
      tenant,
      id,
      row.toString()
    );
  }

  void audit(String actor, String id, String action) {
    db.update(
      "insert into audit(actor,tenant,action) values(?,?,?)",
      actor,
      id,
      action
    );
  }

  ObjectNode view(Shop s, boolean summary) {
    var settings = s.settings.deepCopy();
    if (summary) settings.remove("integrations");
    var t = obj(
      "id",
      s.id,
      "settings",
      settings,
      "staff",
      all("staff", s.id),
      "services",
      all("services", s.id),
      "clients",
      List.of(),
      "bookings",
      List.of(),
      "outbox",
      List.of()
    );
    if (summary) t.put(
      "_bookingsCount",
      db
        .queryForObject(
          "select count(*) from bookings where tenant=?",
          Integer.class,
          s.id
        )
        .intValue()
    );
    else {
      t.set("clients", JSON.valueToTree(all("clients", s.id)));
      t.set("bookings", JSON.valueToTree(all("bookings", s.id)));
      t.set(
        "outbox",
        JSON.valueToTree(
          db.query(
            "select * from message_outbox where tenant=? order by id desc limit 50",
            (r, i) ->
              obj(
                "id",
                r.getLong("id"),
                "ts",
                r.getTimestamp("created").getTime(),
                "channel",
                r.getString("channel"),
                "event",
                r.getString("event"),
                "to",
                r.getString("recipient"),
                "text",
                r.getString("body"),
                "status",
                r.getString("status")
              ),
            s.id
          )
        )
      );
    }
    return t;
  }
}
