package kz.qezek;

import static kz.qezek.Qezek.*;

import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.persistence.*;
import java.util.Optional;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.springframework.data.jpa.repository.*;

@Entity
@Table(name = "tenants")
class Shop {

  @Id
  String id;

  String publicId, slug;

  @JdbcTypeCode(SqlTypes.JSON)
  ObjectNode settings;

  @JdbcTypeCode(SqlTypes.JSON)
  ObjectNode account;

  String value(String k) {
    return str(account, k);
  }

  boolean active() {
    return (
      today().toString().compareTo(value("subStart")) >= 0 &&
      today().toString().compareTo(value("subEnd")) <= 0
    );
  }

  boolean published() {
    return (
      value("pub").equals("PUBLISHED") && value("profile").equals("COMPLETED")
    );
  }

  void writable() {
    check(value("access").equals("FULL_ACCESS"), "read_only");
  }

  void log(String field, String to, String note) {
    account
      .withArray("accessLog")
      .insert(
        0,
        obj(
          "ts",
          now(),
          "field",
          field,
          "from",
          value(field),
          "to",
          to,
          "note",
          note
        )
      );
  }
}

interface Shops extends JpaRepository<Shop, String> {
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @org.springframework.data.jpa.repository.Query("from Shop s where s.id=:id")
  Optional<Shop> locked(String id);

  Optional<Shop> findByPublicId(String key);
  Optional<Shop> findBySlug(String key);

  default Shop get(String id) {
    return locked(id).orElseThrow(() ->
      new IllegalArgumentException("missing")
    );
  }
}
