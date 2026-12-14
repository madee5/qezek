package kz.qezek;

import static kz.qezek.Qezek.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

import com.fasterxml.jackson.databind.node.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "QEZEK_TEST_DB", matches = "true")
class FlowTest {

  @Autowired
  MockMvc mvc;

  ObjectNode call(
    String path,
    Object body,
    String jwt,
    int status
  ) throws Exception {
    var req =
      body == null
        ? get("/api/" + path)
        : post("/api/" + path)
            .contentType(MediaType.APPLICATION_JSON)
            .content(body.toString());
    if (jwt != null) req.header("Authorization", "Bearer " + jwt);
    var r = mvc.perform(req).andReturn().getResponse();
    assertEquals(
      status,
      r.getStatus(),
      path +
        " " +
        r
          .getContentAsString()
          .substring(0, Math.min(50, r.getContentAsString().length()))
    );
    return r.getContentAsString().isBlank()
      ? obj()
      : parse(r.getContentAsString());
  }

  @Test
  void refreshRotatesAndLogoutRevokes() throws Exception {
    var credentials = obj(
      "login",
      System.getenv("ADMIN_LOGIN"),
      "password",
      System.getenv("ADMIN_PASSWORD"),
      "platform",
      true
    );
    var login = mvc
      .perform(
        post("/api/auth/login")
          .contentType(MediaType.APPLICATION_JSON)
          .content(credentials.toString())
      )
      .andReturn()
      .getResponse();
    var original = login.getCookie("qrefresh");
    assertNotNull(original);
    assertTrue(original.isHttpOnly());
    var rotated = mvc
      .perform(
        post("/api/auth/refresh").header("X-Qezek", "1").cookie(original)
      )
      .andReturn()
      .getResponse()
      .getCookie("qrefresh");
    assertNotNull(rotated);
    assertNotEquals(original.getValue(), rotated.getValue());
    assertEquals(
      401,
      mvc
        .perform(
          post("/api/auth/refresh").header("X-Qezek", "1").cookie(original)
        )
        .andReturn()
        .getResponse()
        .getStatus()
    );
    mvc.perform(
      post("/api/auth/logout").header("X-Qezek", "1").cookie(rotated)
    );
    assertEquals(
      401,
      mvc
        .perform(
          post("/api/auth/refresh").header("X-Qezek", "1").cookie(rotated)
        )
        .andReturn()
        .getResponse()
        .getStatus()
    );
  }

  @Test
  void leadQueue() throws Exception {
    var lead = obj(
      "salon",
      "Qezek",
      "name",
      "Test",
      "phone",
      "87001234567",
      "planKey",
      "pro"
    );
    call("public/leads", lead, null, 200);
    call("platform/leads", null, null, 401);
    var credentials = obj(
      "login",
      System.getenv("ADMIN_LOGIN"),
      "password",
      System.getenv("ADMIN_PASSWORD"),
      "platform",
      true
    );
    var jwt = str(call("auth/login", credentials, null, 200), "jwt");
    var response = mvc
      .perform(
        get("/api/platform/leads").header("Authorization", "Bearer " + jwt)
      )
      .andReturn()
      .getResponse();
    var first = JSON.readTree(response.getContentAsString()).get(0);
    assertEquals("77001234567", str(first, "phone"));
    call(
      "platform/leads/" + str(first, "id"),
      obj("status", "contacted"),
      jwt,
      200
    );
  }

  @Test
  void lifecycle() throws Exception {
    String platform = str(
      call(
        "auth/login",
        obj(
          "login",
          System.getenv("ADMIN_LOGIN"),
          "password",
          System.getenv("ADMIN_PASSWORD"),
          "platform",
          true
        ),
        null,
        200
      ),
      "jwt"
    );
    var pay = obj("months", 1, "method", "cash", "amount", 5000);
    var a = call("platform/shops", pay, platform, 200);
    String id = str(a, "tenantId"),
      key = str(a, "publicId");
    String temp = str(call("auth/login", a, null, 200), "jwt");
    call("shop", null, temp, 400);
    String jwt = str(
      call("shop/password", obj("password", token()), temp, 200),
      "jwt"
    );
    call("shop", null, temp, 401);
    call("platform/shops", pay, jwt, 403);
    var another = call("platform/shops", pay, platform, 200);
    call(
      "shop/step",
      obj("tenant", str(another, "tenantId"), "step", 2),
      jwt,
      400
    );
    call(
      "shop/settings",
      obj(
        "tenant",
        id,
        "settings",
        obj(
          "name",
          "Test",
          "city",
          "A",
          "owner",
          "X",
          "address",
          "Y",
          "phone",
          "77001234567"
        )
      ),
      jwt,
      200
    );
    call(
      "shop/service",
      obj(
        "tenant",
        id,
        "service",
        obj("id", "v", "name", "Cut", "dur", 60, "price", 2500, "online", true)
      ),
      jwt,
      200
    );
    var day = obj(
      "on",
      true,
      "from",
      "09:00",
      "to",
      "20:00",
      "bf",
      "13:00",
      "bt",
      "14:00"
    );
    var staff = obj(
      "id",
      "m",
      "name",
      "Master",
      "phone",
      "private",
      "active",
      true,
      "services",
      List.of("v"),
      "schedule",
      Collections.nCopies(7, day)
    );
    call("shop/staff", obj("tenant", id, "staff", staff), jwt, 200);
    call("shop/publish", obj("tenant", id), jwt, 200);
    String path = "public/salons/" + key;
    var p = obj(
      "name",
      "SecretClient",
      "phone",
      "77001234568",
      "staffId",
      "m",
      "serviceId",
      "v",
      "date",
      today().plusDays(2).toString(),
      "start",
      780
    );
    call(path + "/bookings", p, null, 400);
    p.put("start", 660);
    var gate = new CountDownLatch(1);
    Callable<org.springframework.mock.web.MockHttpServletResponse> reserve =
      () -> {
        gate.await();
        return mvc
          .perform(
            post("/api/" + path + "/bookings")
              .contentType(MediaType.APPLICATION_JSON)
              .content(p.toString())
          )
          .andReturn()
          .getResponse();
      };
    ObjectNode b;
    try (var pool = Executors.newFixedThreadPool(2)) {
      var x = pool.submit(reserve);
      var y = pool.submit(reserve);
      gate.countDown();
      var one = x.get();
      var two = y.get();
      assertEquals(Set.of(200, 409), Set.of(one.getStatus(), two.getStatus()));
      b = parse((one.getStatus() == 200 ? one : two).getContentAsString());
    }
    String view = call(path, null, null, 200).toString();
    assertFalse(
      view.contains("private") ||
        view.contains("SecretClient") ||
        view.contains(str(b, "tok"))
    );
    assertEquals(
      b,
      call(
        path + "/find",
        obj("phone", str(p, "phone"), "code", str(b, "code")),
        null,
        200
      )
    );
    call("public/bookings/move", b.put("start", 600), null, 200);
    call("public/bookings/cancel", b, null, 200);
    call(path + "/bookings", p, null, 200);
    String base = "platform/shops/" + id + "/";
    call(base + "access", obj("mode", "READ_ONLY"), platform, 200);
    call("shop", null, jwt, 200);
    call("shop/unpublish", obj("tenant", id), jwt, 400);
    call(base + "booking", obj("disabled", true), platform, 200);
    call(path + "/bookings", p.put("start", 900), null, 400);
    call(base + "payment", pay, platform, 200);
    call(base + "reset", obj(), platform, 200);
    call("shop", null, jwt, 401);
  }
}
