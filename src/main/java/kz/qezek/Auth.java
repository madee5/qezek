package kz.qezek;

import static kz.qezek.Qezek.*;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.*;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Configuration
class Security {

  @Bean
  SecurityFilterChain chain(
    HttpSecurity h,
    JdbcTemplate db,
    @Value("${JWT_SECRET}") String secret
  ) throws Exception {
    check(secret.length() >= 32, "JWT_SECRET too short");
    var key = new SecretKeySpec(
      secret.getBytes(StandardCharsets.UTF_8),
      "HmacSHA256"
    );
    var decoder = NimbusJwtDecoder.withSecretKey(key).build();
    return h
      .csrf(c -> c.disable())
      .sessionManagement(s ->
        s.sessionCreationPolicy(SessionCreationPolicy.STATELESS)
      )
      .authorizeHttpRequests(a ->
        a
          .requestMatchers(
            "/api/auth/login",
            "/api/auth/refresh",
            "/api/auth/logout",
            "/api/public/**"
          )
          .permitAll()
          .requestMatchers("/api/platform/**")
          .hasAuthority("SCOPE_platform")
          .requestMatchers("/api/shop/**")
          .hasAuthority("SCOPE_shop")
          .requestMatchers("/api/**")
          .authenticated()
          .anyRequest()
          .permitAll()
      )
      .oauth2ResourceServer(o ->
        o.jwt(j ->
          j.decoder(raw -> {
            Jwt jwt = decoder.decode(raw);
            if (
              !Boolean.TRUE.equals(
                db.queryForObject(
                  "select exists(select from users where login=? and version=?)",
                  Boolean.class,
                  jwt.getSubject(),
                  jwt.getClaimAsString("rev") == null
                    ? -1
                    : Integer.parseInt(jwt.getClaimAsString("rev"))
                )
              )
            ) throw new BadJwtException("revoked");
            return jwt;
          })
        )
      )
      .build();
  }

  @Bean
  ApplicationRunner bootstrap(
    JdbcTemplate db,
    @Value("${ADMIN_LOGIN}") String login,
    @Value("${ADMIN_PASSWORD}") String password
  ) {
    return args -> {
      if (
        db.queryForObject(
          "select count(*) from users where tenant is null",
          Integer.class
        ) == 0
      ) {
        check(
          password.length() >= 12 &&
            password.getBytes(StandardCharsets.UTF_8).length <= 72,
          "admin password length"
        );
        db.update(
          "insert into users(login,hash) values(?,?)",
          login.trim().toLowerCase(Locale.ROOT),
          Auth.encoder.encode(password)
        );
      }
    };
  }
}

@RestController
@RequestMapping("/api/auth")
@Transactional
class Auth {

  static final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
  final JdbcTemplate db;
  final Shops shops;
  final JwtEncoder signer;
  final boolean secure;

  Auth(
    JdbcTemplate db,
    Shops shops,
    @Value("${JWT_SECRET}") String secret,
    @Value("${COOKIE_SECURE:true}") boolean secure
  ) {
    this.db = db;
    this.shops = shops;
    this.secure = secure;
    signer = new NimbusJwtEncoder(
      new ImmutableSecret<>(secret.getBytes(StandardCharsets.UTF_8))
    );
  }

  static String digest(String raw) {
    try {
      return HexFormat.of().formatHex(
        MessageDigest.getInstance("SHA-256").digest(
          raw.getBytes(StandardCharsets.UTF_8)
        )
      );
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  void cookie(HttpServletResponse res, String raw) {
    res.addHeader(
      "Set-Cookie",
      ResponseCookie.from("qrefresh", raw)
        .httpOnly(true)
        .secure(secure)
        .sameSite("Strict")
        .path("/api/auth")
        .maxAge(raw.isEmpty() ? 0 : 604800)
        .build()
        .toString()
    );
  }

  static void authenticated(boolean ok) {
    if (!ok) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
  }

  @PostMapping("/login")
  Object login(@RequestBody ObjectNode body, HttpServletResponse res) {
    String login = required(body, "login").toLowerCase(Locale.ROOT);
    var rows = db.queryForList(
      "select hash,tenant from users where login=?",
      login
    );
    authenticated(
      !rows.isEmpty() &&
        encoder.matches(
          str(body, "password"),
          (String) rows.getFirst().get("hash")
        )
    );
    check(
      (rows.getFirst().get("tenant") == null) ==
        body.path("platform").asBoolean(),
      "bad_credentials"
    );
    return issue(login, res, true, (String) rows.getFirst().get("hash"));
  }

  @PostMapping(value = "/refresh", headers = "X-Qezek=1")
  Object refresh(
    @CookieValue(defaultValue = "") String qrefresh,
    HttpServletResponse res
  ) {
    var users = db.queryForList(
      "delete from refresh_tokens where digest=? and expires>now() returning login",
      String.class,
      digest(qrefresh)
    );
    authenticated(!users.isEmpty());
    return issue(users.getFirst(), res, false, null);
  }

  @PostMapping(value = "/logout", headers = "X-Qezek=1")
  void logout(
    @CookieValue(defaultValue = "") String qrefresh,
    HttpServletResponse res
  ) {
    db.update("delete from refresh_tokens where digest=?", digest(qrefresh));
    cookie(res, "");
  }

  Object issue(
    String login,
    HttpServletResponse res,
    boolean loginEvent,
    String hash
  ) {
    var row = db.queryForMap(
      "select * from users where login=? for update",
      login
    );
    authenticated(!loginEvent || row.get("hash").equals(hash));
    String tenant = (String) row.get("tenant");
    var out = obj("platform", tenant == null);
    if (tenant != null) {
      var s = shops.get(tenant);
      check(!s.value("access").equals("BLOCKED"), "blocked");
      if (loginEvent) {
        if (s.value("firstLoginAt").isEmpty()) s.account.put(
          "firstLoginAt",
          now()
        );
        s.account.put("lastLoginAt", now());
      }
      out.set("account", s.account);
    }
    Instant time = Instant.now();
    var claims = JwtClaimsSet.builder()
      .subject(login)
      .issuedAt(time)
      .expiresAt(time.plusSeconds(900))
      .claim("scope", tenant == null ? "platform" : "shop")
      .claim("tenant", tenant == null ? "" : tenant)
      .claim("rev", row.get("version").toString())
      .build();
    String raw = token() + token();
    db.update(
      "insert into refresh_tokens values(?,?,now()+interval '7 days')",
      digest(raw),
      login
    );
    cookie(res, raw);
    return out.put(
      "jwt",
      signer
        .encode(
          JwtEncoderParameters.from(
            JwsHeader.with(MacAlgorithm.HS256).build(),
            claims
          )
        )
        .getTokenValue()
    );
  }

  void change(Shop s, String password, boolean temporary) {
    check(
      password.length() >= 8 &&
        password.getBytes(StandardCharsets.UTF_8).length <= 72,
      "weak_password"
    );
    String login = s.value("login");
    check(
      !encoder.matches(
        password,
        db.queryForObject(
          "select hash from users where login=?",
          String.class,
          login
        )
      ),
      "same_password"
    );
    db.update(
      "update users set hash=?,version=version+1 where login=?",
      encoder.encode(password),
      login
    );
    db.update("delete from refresh_tokens where login=?", login);
    s.account.put("mustChange", temporary);
    s.log("password", temporary ? "reset" : "changed", "");
  }
}
