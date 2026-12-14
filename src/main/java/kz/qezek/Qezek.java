package kz.qezek;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.security.SecureRandom;
import java.time.*;
import java.util.*;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.*;

@EnableScheduling
@SpringBootApplication
public class Qezek {

  public static void main(String[] args) {
    SpringApplication.run(Qezek.class, args);
  }

  static final ZoneId Z = ZoneId.of("Asia/Almaty");

  static LocalDate today() {
    return LocalDate.now(Z);
  }

  static String now() {
    return Instant.now().toString();
  }

  static final ObjectMapper JSON = new ObjectMapper();

  static ObjectNode obj(Object... pairs) {
    ObjectNode o = JSON.createObjectNode();
    for (int i = 0; i < pairs.length; i += 2) o.set(
      (String) pairs[i],
      JSON.valueToTree(pairs[i + 1])
    );
    return o;
  }

  static ObjectNode parse(String s) {
    try {
      return (ObjectNode) JSON.readTree(s);
    } catch (Exception e) {
      throw new IllegalArgumentException("invalid");
    }
  }

  static final SecureRandom RNG = new SecureRandom();

  static String token() {
    return HexFormat.of().formatHex(RNG.generateSeed(16));
  }

  static void check(boolean ok, String msg) {
    if (!ok) throw new IllegalArgumentException(msg);
  }

  static String str(JsonNode n, String key) {
    return n.path(key).asText("").trim();
  }

  static String required(JsonNode n, String key) {
    String v = str(n, key);
    check(!v.isBlank() && v.length() <= 256, "invalid_" + key);
    return v;
  }

  static int number(JsonNode n, String key, int min, int max) {
    int v = n.path(key).asInt(-1);
    check(v >= min && v <= max, "invalid_" + key);
    return v;
  }

  static String phone(String p) {
    String d = p.replaceAll("[^0-9]", "");
    if (d.length() == 10) d = "7" + d;
    d = d.replaceFirst("^8(?=.{10}$)", "7");
    check(d.matches("7[0-9]{10}"), "phone");
    return d;
  }
}

@Controller
class Pages {

  @GetMapping({
    "/shop/{id}",
    "/shop/{id}/booking",
    "/shop/{id}/master/{master}",
  })
  String book() {
    return "forward:/book.html";
  }

  @GetMapping("/admin/online-booking")
  String admin() {
    return "forward:/admin.html";
  }

  @GetMapping("/super-admin/barbershops/{id}")
  String adminShop() {
    return "forward:/super.html";
  }
}

@RestControllerAdvice
class Errors {

  @ExceptionHandler({
    IllegalArgumentException.class,
    DateTimeException.class,
    ClassCastException.class,
  })
  ResponseEntity<?> invalid(Exception e) {
    return ResponseEntity.badRequest().body(
      Map.of(
        "error",
        e instanceof IllegalArgumentException
          ? Objects.toString(e.getMessage(), "invalid")
          : "invalid"
      )
    );
  }

  @ExceptionHandler(DataIntegrityViolationException.class)
  ResponseEntity<?> conflict(Exception e) {
    return ResponseEntity.status(409).body(
      Map.of(
        "error",
        e.getMessage().contains("23P01") || e.getMessage().contains("excl")
          ? "taken"
          : "conflict"
      )
    );
  }
}
