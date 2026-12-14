# QEZEK REST API

[Запуск проекта](README.md) · [Авторизация](#auth) · [Клиент и заявки](#public) · [Telegram](#telegram) · [Кабинет салона](#shop) · [Суперадминистратор](#platform)

В справочнике 34 операции. Для маршрутов с параметром `{action}` каждое действие показано отдельно. Нажмите на название операции, чтобы открыть пример запроса и описание ответа.

## Как отправить запрос

- Локальный адрес сервера — `http://localhost:8080`. При `DOCS=true` доступен [Swagger UI](http://localhost:8080/swagger-ui/index.html).
- Для запросов с телом укажите `Content-Type: application/json`. В примерах замените идентификаторы, даты, токены и пароли своими значениями.
- Для кабинета салона и панели платформы войдите через `POST /api/auth/login`. Передавайте поле `jwt` из ответа в заголовке `Authorization: Bearer <jwt>`. JWT действует 15 минут.
- Для обновления сессии сохраните cookie `qrefresh` из ответа на вход. После обновления используйте новую cookie. Временный пароль салона смените через `POST /api/shop/password` перед работой с CRM.

## Как записать клиента

1. Вызовите `GET /api/public/salons/{key}`, где `{key}` — публичный идентификатор или slug салона. Проверьте `_open`. Выберите услугу и мастера из ответа.
2. Учтите рабочий график, перерывы, выходные и занятые интервалы. Время местное, `Asia/Almaty`. Поле `start` задаёт минуты с полуночи, например `600` означает 10:00. Поле `dur` — длительность в минутах.
3. Отправьте `POST /api/public/salons/{key}/bookings`. Сохраните `code` для поиска и `tok` для управления записью. Не публикуйте токен.
4. Для переноса или отмены передайте `tok` в теле соответствующего запроса. Если выбранное время заняли, обновите данные салона и предложите другое время.

## Ответы сервера

| HTTP | Значение |
| --- | --- |
| 200 | Запрос выполнен. Некоторые операции возвращают пустое тело. |
| 400 | Некорректные поля или ограничение бизнес-логики, например `read_only`, `closed` или `late`. |
| 401 | Неверные учётные данные, отсутствующий или недействительный токен. |
| 403 | Роль не разрешает доступ к этому разделу. |
| 409 | Конфликт данных, например пересечение записей одного мастера. |

<a id="auth"></a>

## Авторизация · 3

Для входа владельца салона передайте логин и `platform: false`. Для суперадминистратора укажите email в поле `login` и `platform: true`.

| Метод | Путь | Назначение |
| --- | --- | --- |
| **POST** | `/api/auth/login` | Войти в систему |
| **POST** | `/api/auth/refresh` | Обновить сессию |
| **POST** | `/api/auth/logout` | Выйти |

<details>
<summary><strong>POST</strong> <code>/api/auth/login</code> — Войти в систему</summary>

```json
{
  "login": "barber_000001",
  "password": "<пароль>",
  "platform": false
}
```

**200 OK** · jwt, platform и для салона account. Для суперадмина передайте email в login и platform=true. Сервер задаёт cookie qrefresh.

</details>

<details>
<summary><strong>POST</strong> <code>/api/auth/refresh</code> — Обновить сессию</summary>

Передайте заголовок `X-Qezek: 1` и cookie `qrefresh`. Тело запроса не требуется.

**200 OK** · Новый JWT и новая cookie qrefresh. Предыдущая cookie становится недействительной.

</details>

<details>
<summary><strong>POST</strong> <code>/api/auth/logout</code> — Выйти</summary>

Передайте заголовок `X-Qezek: 1` и cookie `qrefresh`. Тело запроса не требуется.

**200 OK** · Cookie удалена. Выпущенный JWT действует до истечения срока.

</details>

<a id="public"></a>

## Клиент и заявки · 8

JWT не требуется. Токен записи `tok` отличается от JWT пользователя.

| Метод | Путь | Назначение |
| --- | --- | --- |
| **GET** | `/api/public/available/{key}` | Проверить, свободен ли идентификатор салона |
| **GET** | `/api/public/salons/{key}` | Получить салон, услуги, мастеров и занятые интервалы |
| **POST** | `/api/public/salons/{key}/bookings` | Создать запись |
| **POST** | `/api/public/salons/{key}/find` | Найти запись по коду и телефону |
| **POST** | `/api/public/bookings/view` | Открыть запись по токену |
| **POST** | `/api/public/bookings/move` | Перенести запись |
| **POST** | `/api/public/bookings/cancel` | Отменить запись |
| **POST** | `/api/public/leads` | Отправить заявку на подключение |

<details>
<summary><strong>GET</strong> <code>/api/public/available/{key}</code> — Проверить, свободен ли идентификатор салона</summary>

`key` — publicId или slug.

**200 OK** · true, если ключ не занят. Это не проверка времени записи.

</details>

<details>
<summary><strong>GET</strong> <code>/api/public/salons/{key}</code> — Получить салон, услуги, мастеров и занятые интервалы</summary>

`key` — publicId или slug.

**200 OK** · Публичная карточка или пустой ответ. Свободное время рассчитывает интерфейс.

</details>

<details>
<summary><strong>POST</strong> <code>/api/public/salons/{key}/bookings</code> — Создать запись</summary>

`key` — publicId или slug.

```json
{
  "date": "2027-01-15",
  "start": 600,
  "staffId": "m_1",
  "serviceId": "s_1",
  "name": "Алия",
  "phone": "77000000000",
  "note": ""
}
```

**200 OK** · Запись с кодом и токеном управления. start и dur в минутах, время Asia/Almaty.

</details>

<details>
<summary><strong>POST</strong> <code>/api/public/salons/{key}/find</code> — Найти запись по коду и телефону</summary>

`key` — publicId или slug.

```json
{
  "code": "ABC234",
  "phone": "77000000000"
}
```

**200 OK** · Запись с токеном или пустой ответ.

</details>

<details>
<summary><strong>POST</strong> <code>/api/public/bookings/view</code> — Открыть запись по токену</summary>

```json
{
  "tok": "0123456789abcdef0123456789abcdef"
}
```

**200 OK** · Карточка салона t и запись b. При неизвестном токене ответ пуст.

</details>

<details>
<summary><strong>POST</strong> <code>/api/public/bookings/move</code> — Перенести запись</summary>

```json
{
  "tok": "0123456789abcdef0123456789abcdef",
  "date": "2027-01-15",
  "start": 600,
  "staffId": "m_1"
}
```

**200 OK** · Запись с кодом и токеном управления. start и dur в минутах, время Asia/Almaty.

</details>

<details>
<summary><strong>POST</strong> <code>/api/public/bookings/cancel</code> — Отменить запись</summary>

```json
{
  "tok": "0123456789abcdef0123456789abcdef"
}
```

**200 OK** · Запись со статусом cancelled или пустой ответ для неизвестного токена.

</details>

<details>
<summary><strong>POST</strong> <code>/api/public/leads</code> — Отправить заявку на подключение</summary>

```json
{
  "salon": "Studio",
  "name": "Алия",
  "phone": "77000000000",
  "city": "Алматы",
  "planKey": "pro",
  "comment": ""
}
```

**200 OK** · Заявка принята. Тарифы start, pro, net.

</details>

<a id="telegram"></a>

## Интеграции · 1

Этот маршрут принимает обновления от Telegram.

| Метод | Путь | Назначение |
| --- | --- | --- |
| **POST** | `/api/public/telegram` | Привязать чат через webhook Telegram |

<details>
<summary><strong>POST</strong> <code>/api/public/telegram</code> — Привязать чат через webhook Telegram</summary>

Передайте заголовок `X-Telegram-Bot-Api-Secret-Token` со значением `TG_WEBHOOK_SECRET`.

```json
{
  "message": {
    "text": "/start 0123456789abcdef0123456789abcdef",
    "chat": {
      "id": 12345,
      "type": "private"
    }
  }
}
```

**200 OK** · Пустой ответ. Обрабатывается команда /start в личном чате.

</details>

<a id="shop"></a>

## Администратор салона · 14

Нужен JWT владельца салона. Для действий с полем `tenant` возьмите его значение из `account.tenantId` в ответе на вход. В режиме `READ_ONLY` изменение данных салона запрещено.

| Метод | Путь | Назначение |
| --- | --- | --- |
| **GET** | `/api/shop` | Загрузить данные CRM |
| **GET** | `/api/shop/online` | Проверить статус онлайн-записи |
| **POST** | `/api/shop/password` | Сменить пароль |
| **POST** | `/api/shop/settings` | Обновить настройки |
| **POST** | `/api/shop/step` | Сохранить шаг настройки |
| **POST** | `/api/shop/complete` | Завершить настройку |
| **POST** | `/api/shop/publish` | Опубликовать салон |
| **POST** | `/api/shop/unpublish` | Снять с публикации |
| **POST** | `/api/shop/staff` | Добавить или изменить мастера и график |
| **POST** | `/api/shop/removeStaff` | Удалить мастера |
| **POST** | `/api/shop/service` | Добавить или изменить услугу |
| **POST** | `/api/shop/removeService` | Удалить услугу |
| **POST** | `/api/shop/client` | Добавить или изменить клиента |
| **POST** | `/api/shop/booking` | Создать или изменить запись и статус |

<details>
<summary><strong>GET</strong> <code>/api/shop</code> — Загрузить данные CRM</summary>

**200 OK** · account и t с настройками, мастерами, услугами, клиентами, записями и очередью.

</details>

<details>
<summary><strong>GET</strong> <code>/api/shop/online</code> — Проверить статус онлайн-записи</summary>

**200 OK** · Статус подписки, публикации, профиля и bookingAvailable.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/password</code> — Сменить пароль</summary>

```json
{
  "password": "<новый пароль>"
}
```

**200 OK** · Новая сессия. Минимум 8 символов, до 72 байт.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/settings</code> — Обновить настройки</summary>

```json
{
  "tenant": "t_1",
  "settings": {
    "name": "Studio",
    "owner": "Алия",
    "city": "Алматы",
    "address": "Абая, 1",
    "phone": "77000000000",
    "step": 30,
    "horizon": 30,
    "notice": 1,
    "cancelH": 3,
    "autoConfirm": true
  }
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/step</code> — Сохранить шаг настройки</summary>

```json
{
  "tenant": "t_1",
  "step": 2
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/complete</code> — Завершить настройку</summary>

```json
{
  "tenant": "t_1"
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/publish</code> — Опубликовать салон</summary>

```json
{
  "tenant": "t_1"
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/unpublish</code> — Снять с публикации</summary>

```json
{
  "tenant": "t_1"
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/staff</code> — Добавить или изменить мастера и график</summary>

```json
{
  "tenant": "t_1",
  "staff": {
    "id": "m_1",
    "name": "Алия",
    "active": true,
    "services": [
      "s_1"
    ],
    "off": [],
    "schedule": [
      {
        "on": false,
        "from": "09:00",
        "to": "19:00",
        "bf": "13:00",
        "bt": "14:00"
      },
      {
        "on": true,
        "from": "09:00",
        "to": "19:00",
        "bf": "13:00",
        "bt": "14:00"
      },
      {
        "on": true,
        "from": "09:00",
        "to": "19:00",
        "bf": "13:00",
        "bt": "14:00"
      },
      {
        "on": true,
        "from": "09:00",
        "to": "19:00",
        "bf": "13:00",
        "bt": "14:00"
      },
      {
        "on": true,
        "from": "09:00",
        "to": "19:00",
        "bf": "13:00",
        "bt": "14:00"
      },
      {
        "on": true,
        "from": "09:00",
        "to": "19:00",
        "bf": "13:00",
        "bt": "14:00"
      },
      {
        "on": true,
        "from": "09:00",
        "to": "19:00",
        "bf": "13:00",
        "bt": "14:00"
      }
    ]
  }
}
```

**200 OK** · Обновлённый аккаунт. Первый день массива — воскресенье.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/removeStaff</code> — Удалить мастера</summary>

```json
{
  "tenant": "t_1",
  "id": "m_1"
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/service</code> — Добавить или изменить услугу</summary>

```json
{
  "tenant": "t_1",
  "service": {
    "id": "s_1",
    "name": "Стрижка",
    "dur": 45,
    "price": 5000,
    "online": true
  },
  "assigned": [
    "m_1"
  ]
}
```

**200 OK** · Обновлённый аккаунт. Передайте полный список назначенных мастеров в assigned.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/removeService</code> — Удалить услугу</summary>

```json
{
  "tenant": "t_1",
  "id": "s_1"
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/client</code> — Добавить или изменить клиента</summary>

```json
{
  "tenant": "t_1",
  "client": {
    "id": "c_1",
    "name": "Алия",
    "phone": "77000000000",
    "note": ""
  }
}
```

**200 OK** · Обновлённый аккаунт салона.

</details>

<details>
<summary><strong>POST</strong> <code>/api/shop/booking</code> — Создать или изменить запись и статус</summary>

```json
{
  "tenant": "t_1",
  "booking": {
    "id": "b_1",
    "tenant": "t_1",
    "date": "2027-01-15",
    "start": 600,
    "staffId": "m_1",
    "serviceId": "s_1",
    "clientId": "c_1",
    "code": "ABC234",
    "tok": "0123456789abcdef0123456789abcdef",
    "dur": 45,
    "price": 5000,
    "status": "confirmed",
    "source": "admin",
    "note": ""
  }
}
```

**200 OK** · Обновлённый аккаунт. Статусы pending, confirmed, cancelled, done, noshow. Для новой записи сгенерируйте уникальные id, code и случайный tok из 32 hex-символов.

</details>

<a id="platform"></a>

## Суперадминистратор · 8

Нужен JWT суперадминистратора. В пути `/shops/{id}` укажите внутренний `tenantId`, а не публичный идентификатор из ссылки для клиентов.

| Метод | Путь | Назначение |
| --- | --- | --- |
| **GET** | `/api/platform/shops` | Список салонов |
| **POST** | `/api/platform/shops` | Создать салон и учесть первую оплату |
| **POST** | `/api/platform/shops/{id}/payment` | Учесть оплату и продлить подписку |
| **POST** | `/api/platform/shops/{id}/access` | Изменить режим доступа |
| **POST** | `/api/platform/shops/{id}/booking` | Отключить или включить онлайн-запись |
| **POST** | `/api/platform/shops/{id}/reset` | Сбросить пароль салона |
| **GET** | `/api/platform/leads` | Список заявок |
| **POST** | `/api/platform/leads/{id}` | Изменить статус заявки |

<details>
<summary><strong>GET</strong> <code>/api/platform/shops</code> — Список салонов</summary>

**200 OK** · Массив объектов acc и t.

</details>

<details>
<summary><strong>POST</strong> <code>/api/platform/shops</code> — Создать салон и учесть первую оплату</summary>

```json
{
  "amount": 15000,
  "months": 1,
  "method": "cash",
  "comment": ""
}
```

**200 OK** · tenantId, num, login, password, subEnd, publicId. Временный пароль сохраните сразу. Можно передать start в формате YYYY-MM-DD.

</details>

<details>
<summary><strong>POST</strong> <code>/api/platform/shops/{id}/payment</code> — Учесть оплату и продлить подписку</summary>

`id` — ID салона (tenantId).

```json
{
  "amount": 15000,
  "months": 1,
  "method": "cash",
  "comment": ""
}
```

**200 OK** · Аккаунт с обновлённым subEnd. Оплата учитывается вручную.

</details>

<details>
<summary><strong>POST</strong> <code>/api/platform/shops/{id}/access</code> — Изменить режим доступа</summary>

`id` — ID салона (tenantId).

```json
{
  "mode": "READ_ONLY",
  "note": ""
}
```

**200 OK** · Аккаунт. Режимы FULL_ACCESS, READ_ONLY, BLOCKED.

</details>

<details>
<summary><strong>POST</strong> <code>/api/platform/shops/{id}/booking</code> — Отключить или включить онлайн-запись</summary>

`id` — ID салона (tenantId).

```json
{
  "disabled": true,
  "note": ""
}
```

**200 OK** · Аккаунт. Для включения передайте false.

</details>

<details>
<summary><strong>POST</strong> <code>/api/platform/shops/{id}/reset</code> — Сбросить пароль салона</summary>

`id` — ID салона (tenantId).

```json
{}
```

**200 OK** · Новый временный password.

</details>

<details>
<summary><strong>GET</strong> <code>/api/platform/leads</code> — Список заявок</summary>

**200 OK** · Заявки от новых к старым.

</details>

<details>
<summary><strong>POST</strong> <code>/api/platform/leads/{id}</code> — Изменить статус заявки</summary>

`id` — ID заявки.

```json
{
  "status": "contacted"
}
```

**200 OK** · Пустой ответ. Статусы new, contacted, converted, rejected.

</details>
