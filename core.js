/* QEZEK core: i18n, theme, multi-tenant demo store, slots engine, booking ops, notification outbox.
   DemoAdapter keeps every tenant in its own localStorage key (logical isolation by tenant_id).
   ApiAdapter describes the REST contract a real backend must implement. */
(function(){
const QZ=window.QZ={};
const pad=n=>String(n).padStart(2,'0');
QZ.esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
QZ.ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
QZ.parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
QZ.addDays=(s,n)=>{const d=QZ.parse(s);d.setDate(d.getDate()+n);return QZ.ymd(d)};
QZ.today=()=>QZ.ymd(new Date());
QZ.nowMin=()=>{const d=new Date();return d.getHours()*60+d.getMinutes()};
QZ.hm=m=>pad(Math.floor(m/60))+':'+pad(m%60);
QZ.toMin=t=>{if(!t)return 0;const[h,m]=t.split(':').map(Number);return h*60+(m||0)};
QZ.money=n=>Math.round(n||0).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' ')+' ₸';
QZ.uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
QZ.token=()=>{const a=new Uint8Array(16);try{crypto.getRandomValues(a)}catch(e){for(let i=0;i<16;i++)a[i]=Math.random()*256}return[...a].map(x=>x.toString(16).padStart(2,'0')).join('')};
QZ.code=()=>{const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<6;i++)s+=a[Math.floor(Math.random()*a.length)];return s};
QZ.normPhone=p=>{let d=String(p||'').replace(/\D/g,'');if(d.length===11&&d[0]==='8')d='7'+d.slice(1);if(d.length===10)d='7'+d;return d};
QZ.fmtPhone=p=>{const d=QZ.normPhone(p);if(d.length!==11)return p||'';return`+7 ${d.slice(1,4)} ${d.slice(4,7)} ${d.slice(7,9)} ${d.slice(9)}`};
QZ.validPhone=p=>/^7[0-9]{10}$/.test(QZ.normPhone(p));
QZ.slugify=s=>{const m={а:'a',ә:'a',б:'b',в:'v',г:'g',ғ:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',қ:'q',л:'l',м:'m',н:'n',ң:'n',о:'o',ө:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ұ:'u',ү:'u',ф:'f',х:'h',һ:'h',ц:'c',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'y',і:'i',ь:'',э:'e',ю:'yu',я:'ya'};return String(s||'').toLowerCase().split('').map(c=>m[c]??c).join('').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)};

/* ---------- i18n ---------- */
const T={ru:{
 nav_features:'Возможности',nav_pricing:'Тарифы',nav_faq:'Вопросы',nav_login:'Войти',nav_try:'Попробовать бесплатно',
 hero_t:'Онлайн-запись и CRM для салонов Казахстана',hero_s:'Клиенты записываются сами, 24/7 и без регистрации. Вы видите календарь, выручку и базу клиентов в одной панели.',
 hero_cta:'Начать бесплатно',hero_demo:'Открыть демо-запись',hero_admin:'Демо панели',hero_note:'14 дней бесплатно · без карты · оплата в тенге',
 f_t:'Всё, что нужно салону, и ничего лишнего',
 f1:'Онлайн-запись по ссылке',f1d:'Своя страница записи для каждого салона: услуги, мастера с фото, свободное время.',
 f2:'Интерактивный календарь',f2d:'Записи по мастерам на день и неделю. Перетаскивайте запись, чтобы перенести её.',
 f3:'Финансы и аналитика',f3d:'Выручка, средний чек, загрузка мастеров и топ услуг за любой период.',
 f4:'Клиентская база',f4d:'История визитов, сумма покупок, заметки. Клиент находится по номеру телефона.',
 f5:'WhatsApp и Telegram',f5d:'Подтверждения и напоминания клиентам. Шаблоны готовы, отправка — после подключения API.',
 f6:'Несколько салонов',f6d:'Каждый салон — отдельный аккаунт, своя ссылка и изолированные данные.',
 how_t:'Запуск за 10 минут',how1:'Создайте салон',how1d:'Название, город, адрес — и у вас уже есть ссылка для записи.',how2:'Добавьте мастеров и услуги',how2d:'Фото, цены в тенге, длительность, график работы.',how3:'Поделитесь ссылкой',how3d:'В Instagram, 2ГИС, WhatsApp. Записи сразу падают в календарь.',
 p_t:'Простые тарифы в тенге',p_m:'Помесячно',p_y:'За год −20%',p_mo:'/ мес',p_pop:'Популярный',p_choose:'Выбрать',
 p1:'Старт',p1f:'1 мастер|Онлайн-запись|Календарь и клиенты|Базовая аналитика',
 p2:'Салон',p2f:'До 8 мастеров|Всё из «Старт»|Финансовая аналитика|WhatsApp и Telegram уведомления|Графики работы',
 p3:'Сеть',p3f:'Без лимита мастеров|Несколько филиалов|Роли и доступы|API и интеграции|Персональный менеджер',
 su_t:'Создайте салон',su_s:'В демо-режиме аккаунт создаётся в этом браузере. С backend здесь будет регистрация по SMS.',
 su_name:'Название салона',su_city:'Город',su_phone:'Телефон владельца',su_slug:'Ссылка для записи',su_go:'Создать салон',su_free:'свободно',su_busy:'занято',
 faq_t:'Частые вопросы',
 q1:'Нужна ли клиенту регистрация?',a1:'Нет. Клиент выбирает услугу, мастера и время, вводит имя и телефон. Для отмены или переноса — код записи и телефон.',
 q2:'Как работают уведомления в WhatsApp?',a2:'Через официальный WhatsApp Business API (Meta). Шаблоны и очередь сообщений уже есть в панели; реальная отправка включается после подключения backend и номера.',
 q3:'Данные разных салонов видны друг другу?',a3:'Нет. Каждая запись хранится с идентификатором салона, а сервер отдаёт только данные вашего аккаунта.',
 q4:'Можно ли платить через Kaspi?',a4:'Планируется оплата подписки через Kaspi Pay и банковские карты — это часть backend.',
 foot:'QEZEK — CRM и онлайн-запись для салонов красоты и барбершопов.',
 demo_banner:'Демо-режим: данные хранятся только в этом браузере, сообщения не отправляются.',
 /* booking */
 b_services:'Услуга',b_master:'Мастер',b_time:'Время',b_details:'Данные',b_any:'Любой мастер',b_any_d:'Ближайшее свободное время',
 b_next:'Далее',b_back:'Назад',b_book:'Записаться',b_min:'мин',b_nearest:'Ближайшее: {t}',b_no_slots:'Нет свободного времени',
 b_morning:'Утро',b_day:'День',b_evening:'Вечер',b_name:'Ваше имя',b_phone:'Телефон',b_comment:'Комментарий для мастера',
 b_noreg:'Регистрация не нужна. Мы пришлём подтверждение на этот номер.',b_consent:'Согласен на обработку персональных данных',
 b_done:'Вы записаны',b_pending:'Ожидает подтверждения салоном',b_confirmed:'Запись подтверждена',b_code:'Код записи',
 b_cancel:'Отменить запись',b_move:'Перенести',b_again:'Записаться ещё',b_my:'Мои записи',b_find:'Найти запись',
 b_find_s:'Введите код из подтверждения и номер телефона.',b_notfound:'Запись не найдена. Проверьте код и телефон.',
 b_cancelled:'Запись отменена',b_cancel_q:'Точно отменить запись?',b_yes_cancel:'Да, отменить',b_keep:'Оставить',
 b_moved:'Запись перенесена',b_moving:'Перенос записи',b_too_late:'Отменить онлайн можно не позже чем за {h} ч. Позвоните в салон.',
 b_taken:'Это время только что заняли. Выберите другое.',b_choose_salon:'Выберите салон',b_total:'Итого',b_with:'у {m}',
 b_err_name:'Введите имя',b_err_phone:'Введите номер в формате +7 7xx xxx xx xx',b_err_consent:'Нужно согласие',b_today:'Сегодня',b_tomorrow:'Завтра',
 /* admin */
 m_dash:'Дашборд',m_cal:'Календарь',m_staff:'Сотрудники',m_services:'Услуги',m_clients:'Клиенты',m_sched:'Графики работы',m_integr:'Интеграции',m_settings:'Настройки',m_system:'Статус и архитектура',
 a_booking_link:'Ссылка для записи',a_copy:'Копировать',a_copied:'Скопировано',a_open:'Открыть',a_new_salon:'Новый салон',
 a_today:'Сегодня',a_7d:'7 дней',a_30d:'30 дней',a_revenue:'Выручка',a_bookings:'Записи',a_avg:'Средний чек',a_newc:'Новые клиенты',a_cancel_rate:'Отмены',a_load:'Загрузка',
 a_rev_by_day:'Выручка по дням',a_top_services:'Топ услуг',a_top_staff:'Мастера',a_upcoming:'Ближайшие записи',a_pending:'Ждут подтверждения',a_none:'Пока пусто',
 a_confirm:'Подтвердить',a_new_booking:'Новая запись',a_day:'День',a_week:'Неделя',a_all_staff:'Все мастера',
 s_pending:'Ожидается',s_confirmed:'Подтверждено',s_arrived:'Клиент пришёл',s_done:'Завершено',s_cancelled:'Отменено',s_noshow:'Не пришёл',
 f_client:'Клиент',f_phone:'Телефон',f_service:'Услуга',f_master:'Мастер',f_date:'Дата',f_time:'Время',f_status:'Статус',f_note:'Заметка',f_price:'Цена, ₸',f_dur:'Длительность, мин',f_name:'Имя',f_role:'Должность',f_cat:'Категория',f_online:'Доступна онлайн',f_active:'Активен',f_photo:'Фото',f_color:'Цвет в календаре',
 a_save:'Сохранить',a_cancel:'Отмена',a_delete:'Удалить',a_cancel_booking:'Отменить запись',a_add:'Добавить',a_edit:'Изменить',a_close:'Закрыть',a_upload:'Загрузить фото',
 a_conflict:'Время пересекается с другой записью мастера',a_saved:'Сохранено',a_deleted:'Удалено',a_moved:'Запись перенесена',
 a_add_staff:'Добавить сотрудника',a_add_service:'Добавить услугу',a_add_client:'Добавить клиента',a_search:'Поиск по имени или телефону',
 a_visits:'Визиты',a_spent:'Потратил',a_last:'Последний визит',a_history:'История',a_export:'Скопировать CSV',a_book_client:'Записать',
 a_works:'Работает',a_off:'Выходной',a_from:'С',a_to:'До',a_break:'Перерыв',a_daysoff:'Выходные дни и отпуск',a_apply_all:'Применить ко всем мастерам',
 a_salon:'Салон',a_rules:'Правила записи',a_step:'Шаг сетки',a_notice:'Минимум до записи, ч',a_horizon:'Запись вперёд, дней',a_autoconf:'Подтверждать онлайн-записи автоматически',a_cancel_h:'Отмена клиентом не позже, ч',a_addr:'Адрес',a_city:'Город',a_desc:'Описание',a_slug:'Адрес страницы',a_slug_taken:'Этот адрес занят другим салоном',a_hours:'Часы салона',a_lang:'Язык по умолчанию',a_plan:'Тариф',a_reset:'Сбросить демо-данные',a_danger:'Демо-данные',
 i_wa:'WhatsApp Business API',i_tg:'Telegram Bot API',i_need_backend:'Нужен backend',i_templates:'Шаблоны сообщений',i_outbox:'Очередь сообщений',i_outbox_s:'Сообщения формируются при каждом событии. В демо они не отправляются.',i_clear:'Очистить',
 i_created:'Новая запись',i_cancelled:'Отмена',i_moved:'Перенос',i_reminder:'Напоминание за 2 часа',i_vars:'Переменные',
 sys_demo:'Работает в демо',sys_backend:'Нужен backend',sys_partial:'Частично',
},kk:{
 nav_features:'Мүмкіндіктер',nav_pricing:'Тарифтер',nav_faq:'Сұрақтар',nav_login:'Кіру',nav_try:'Тегін байқап көру',
 hero_t:'Қазақстандағы салондарға арналған онлайн-жазылу және CRM',hero_s:'Клиенттер тәулік бойы, тіркелусіз өздері жазылады. Күнтізбе, табыс және клиенттер базасы — бір панельде.',
 hero_cta:'Тегін бастау',hero_demo:'Демо-жазылуды ашу',hero_admin:'Панель демосы',hero_note:'14 күн тегін · картасыз · теңгемен төлем',
 f_t:'Салонға керектінің бәрі, артығы жоқ',
 f1:'Сілтеме арқылы онлайн-жазылу',f1d:'Әр салонның өз жазылу беті: қызметтер, суретті шеберлер, бос уақыт.',
 f2:'Интерактивті күнтізбе',f2d:'Шеберлер бойынша күн мен апта жазбалары. Жазбаны сүйреп ауыстырыңыз.',
 f3:'Қаржы және аналитика',f3d:'Табыс, орташа чек, шеберлердің жүктемесі және үздік қызметтер.',
 f4:'Клиенттер базасы',f4d:'Келу тарихы, жалпы сома, жазбалар. Клиент телефон нөмірі арқылы табылады.',
 f5:'WhatsApp және Telegram',f5d:'Клиенттерге растау мен еске салу. Үлгілер дайын, жіберу — API қосылғаннан кейін.',
 f6:'Бірнеше салон',f6d:'Әр салон — жеке аккаунт, өз сілтемесі және оқшауланған деректер.',
 how_t:'10 минутта іске қосу',how1:'Салон құрыңыз',how1d:'Атауы, қаласы, мекенжайы — жазылу сілтемесі дайын.',how2:'Шеберлер мен қызметтерді қосыңыз',how2d:'Сурет, теңгедегі баға, ұзақтығы, жұмыс кестесі.',how3:'Сілтемемен бөлісіңіз',how3d:'Instagram, 2ГИС, WhatsApp-та. Жазбалар бірден күнтізбеге түседі.',
 p_t:'Теңгедегі қарапайым тарифтер',p_m:'Ай сайын',p_y:'Жылына −20%',p_mo:'/ ай',p_pop:'Танымал',p_choose:'Таңдау',
 p1:'Старт',p1f:'1 шебер|Онлайн-жазылу|Күнтізбе және клиенттер|Негізгі аналитика',
 p2:'Салон',p2f:'8 шеберге дейін|«Старт»-тың бәрі|Қаржылық аналитика|WhatsApp және Telegram хабарламалары|Жұмыс кестелері',
 p3:'Желі',p3f:'Шеберлер шектеусіз|Бірнеше филиал|Рөлдер мен рұқсаттар|API және интеграциялар|Жеке менеджер',
 su_t:'Салон құрыңыз',su_s:'Демо-режимде аккаунт осы браузерде құрылады. Backend-пен мұнда SMS арқылы тіркелу болады.',
 su_name:'Салон атауы',su_city:'Қала',su_phone:'Иесінің телефоны',su_slug:'Жазылу сілтемесі',su_go:'Салон құру',su_free:'бос',su_busy:'бос емес',
 faq_t:'Жиі қойылатын сұрақтар',
 q1:'Клиентке тіркелу керек пе?',a1:'Жоқ. Клиент қызметті, шеберді және уақытты таңдап, аты мен телефонын енгізеді. Болдырмау немесе ауыстыру үшін — жазба коды мен телефон.',
 q2:'WhatsApp хабарламалары қалай жұмыс істейді?',a2:'Ресми WhatsApp Business API (Meta) арқылы. Үлгілер мен хабарлама кезегі панельде бар; нақты жіберу backend пен нөмір қосылғаннан кейін іске қосылады.',
 q3:'Әр салонның деректері бір-біріне көрінеді ме?',a3:'Жоқ. Әр жазба салон идентификаторымен сақталады, сервер тек сіздің аккаунтыңыздың деректерін береді.',
 q4:'Kaspi арқылы төлеуге бола ма?',a4:'Жазылымды Kaspi Pay және банк карталары арқылы төлеу жоспарланған — бұл backend бөлігі.',
 foot:'QEZEK — сұлулық салондары мен барбершоптарға арналған CRM және онлайн-жазылу.',
 demo_banner:'Демо-режим: деректер тек осы браузерде сақталады, хабарламалар жіберілмейді.',
 b_services:'Қызмет',b_master:'Шебер',b_time:'Уақыт',b_details:'Деректер',b_any:'Кез келген шебер',b_any_d:'Ең жақын бос уақыт',
 b_next:'Әрі қарай',b_back:'Артқа',b_book:'Жазылу',b_min:'мин',b_nearest:'Ең жақын: {t}',b_no_slots:'Бос уақыт жоқ',
 b_morning:'Таң',b_day:'Күндіз',b_evening:'Кеш',b_name:'Атыңыз',b_phone:'Телефон',b_comment:'Шеберге пікір',
 b_noreg:'Тіркелу қажет емес. Растауды осы нөмірге жібереміз.',b_consent:'Дербес деректерді өңдеуге келісемін',
 b_done:'Сіз жазылдыңыз',b_pending:'Салонның растауын күтуде',b_confirmed:'Жазба расталды',b_code:'Жазба коды',
 b_cancel:'Жазбаны болдырмау',b_move:'Ауыстыру',b_again:'Тағы жазылу',b_my:'Менің жазбаларым',b_find:'Жазбаны табу',
 b_find_s:'Растаудағы кодты және телефон нөмірін енгізіңіз.',b_notfound:'Жазба табылмады. Код пен телефонды тексеріңіз.',
 b_cancelled:'Жазба болдырылмады',b_cancel_q:'Жазбаны шынымен болдырмайсыз ба?',b_yes_cancel:'Иә, болдырмау',b_keep:'Қалдыру',
 b_moved:'Жазба ауыстырылды',b_moving:'Жазбаны ауыстыру',b_too_late:'Онлайн болдырмау {h} сағат бұрын ғана мүмкін. Салонға қоңырау шалыңыз.',
 b_taken:'Бұл уақыт жаңа ғана бос емес болды. Басқасын таңдаңыз.',b_choose_salon:'Салонды таңдаңыз',b_total:'Барлығы',b_with:'{m}',
 b_err_name:'Атыңызды енгізіңіз',b_err_phone:'Нөмірді +7 7xx xxx xx xx форматында енгізіңіз',b_err_consent:'Келісім қажет',b_today:'Бүгін',b_tomorrow:'Ертең',
 m_dash:'Дашборд',m_cal:'Күнтізбе',m_staff:'Қызметкерлер',m_services:'Қызметтер',m_clients:'Клиенттер',m_sched:'Жұмыс кестесі',m_integr:'Интеграциялар',m_settings:'Баптаулар',m_system:'Күйі және архитектура',
 a_booking_link:'Жазылу сілтемесі',a_copy:'Көшіру',a_copied:'Көшірілді',a_open:'Ашу',a_new_salon:'Жаңа салон',
 a_today:'Бүгін',a_7d:'7 күн',a_30d:'30 күн',a_revenue:'Табыс',a_bookings:'Жазбалар',a_avg:'Орташа чек',a_newc:'Жаңа клиенттер',a_cancel_rate:'Болдырмау',a_load:'Жүктеме',
 a_rev_by_day:'Күн бойынша табыс',a_top_services:'Үздік қызметтер',a_top_staff:'Шеберлер',a_upcoming:'Жақын жазбалар',a_pending:'Растауды күтуде',a_none:'Әзірге бос',
 a_confirm:'Растау',a_new_booking:'Жаңа жазба',a_day:'Күн',a_week:'Апта',a_all_staff:'Барлық шеберлер',
 s_pending:'Күтілуде',s_confirmed:'Расталды',s_arrived:'Клиент келді',s_done:'Аяқталды',s_cancelled:'Болдырылмады',s_noshow:'Келмеді',
 f_client:'Клиент',f_phone:'Телефон',f_service:'Қызмет',f_master:'Шебер',f_date:'Күні',f_time:'Уақыты',f_status:'Күйі',f_note:'Жазба',f_price:'Бағасы, ₸',f_dur:'Ұзақтығы, мин',f_name:'Аты',f_role:'Лауазымы',f_cat:'Санат',f_online:'Онлайн қолжетімді',f_active:'Белсенді',f_photo:'Сурет',f_color:'Күнтізбедегі түсі',
 a_save:'Сақтау',a_cancel:'Бас тарту',a_delete:'Жою',a_cancel_booking:'Жазбаны болдырмау',a_add:'Қосу',a_edit:'Өзгерту',a_close:'Жабу',a_upload:'Сурет жүктеу',
 a_conflict:'Уақыт шебердің басқа жазбасымен қиылысады',a_saved:'Сақталды',a_deleted:'Жойылды',a_moved:'Жазба ауыстырылды',
 a_add_staff:'Қызметкер қосу',a_add_service:'Қызмет қосу',a_add_client:'Клиент қосу',a_search:'Аты немесе телефон бойынша іздеу',
 a_visits:'Келулер',a_spent:'Жұмсады',a_last:'Соңғы келу',a_history:'Тарих',a_export:'CSV көшіру',a_book_client:'Жазу',
 a_works:'Жұмыс',a_off:'Демалыс',a_from:'Бастап',a_to:'Дейін',a_break:'Үзіліс',a_daysoff:'Демалыс күндері мен демалыс',a_apply_all:'Барлық шеберлерге қолдану',
 a_salon:'Салон',a_rules:'Жазылу ережелері',a_step:'Тор қадамы',a_notice:'Жазылуға дейін кемінде, сағ',a_horizon:'Алдын ала жазылу, күн',a_autoconf:'Онлайн-жазбаларды автоматты растау',a_cancel_h:'Клиент болдырмауы кемінде, сағ',a_addr:'Мекенжай',a_city:'Қала',a_desc:'Сипаттама',a_slug:'Бет мекенжайы',a_slug_taken:'Бұл мекенжайды басқа салон алған',a_hours:'Салон уақыты',a_lang:'Әдепкі тіл',a_plan:'Тариф',a_reset:'Демо-деректерді қалпына келтіру',a_danger:'Демо-деректер',
 i_wa:'WhatsApp Business API',i_tg:'Telegram Bot API',i_need_backend:'Backend қажет',i_templates:'Хабарлама үлгілері',i_outbox:'Хабарлама кезегі',i_outbox_s:'Хабарламалар әр оқиғада құрылады. Демода олар жіберілмейді.',i_clear:'Тазалау',
 i_created:'Жаңа жазба',i_cancelled:'Болдырмау',i_moved:'Ауыстыру',i_reminder:'2 сағат бұрын еске салу',i_vars:'Айнымалылар',
 sys_demo:'Демода жұмыс істейді',sys_backend:'Backend қажет',sys_partial:'Ішінара',
}};
Object.assign(T.ru,{nav_try:"Подключить салон",hero_cta:"Подключить салон",hero_note:"Оплата наличными или переводом · настройка за 15 минут без нашего участия",su_t:"Подключите свой салон",su_s:"Оставьте заявку — менеджер QEZEK свяжется с вами, примет оплату и пришлёт логин и пароль.",su_go:"Отправить заявку",how1:"Оставьте заявку и оплатите",how1d:"Наличными или переводом — менеджер подтвердит оплату и активирует подписку.",how2:"Получите логин и пароль",how2d:"Пришлём доступ в WhatsApp. При первом входе вы смените пароль.",how3:"Настройте и опубликуйте",how3d:"Мастера, услуги, цены, график — 4 шага. Затем ссылка для клиентов готова.",fl1:"Заявка",fl1d:"Вы оставляете контакты — мы перезваниваем.",fl2:"Оплата и доступ",fl2d:"Менеджер создаёт учётную запись и присылает логин и пароль.",fl3:"Самостоятельная настройка",fl3d:"Вы заполняете профиль и публикуете страницу записи.",ld_name:"Ваше имя",ld_comment:"Комментарий",ld_ok:"Заявка отправлена",ld_ok_s:"Менеджер QEZEK свяжется с вами в течение рабочего дня.",ld_demo:"Демо: заявка видна в панели суперадминистратора в этом браузере.",
 b_powered:'Онлайн-запись работает на QEZEK',b_choose_time:'Выберите время',b_assigned:'Мастер: {m}',b_any_note:'Подберём свободного мастера',
 b_manage_link:'Ссылка для управления записью',b_manage_s:'Сохраните её: по ней можно отменить или перенести запись без звонка.',b_copy_link:'Скопировать ссылку',
 b_add_cal:'Добавить в календарь',b_address:'Адрес',b_more:'Подробнее',b_free_n:'{n} свободно',b_wrong_link:'Ссылка недействительна или запись уже удалена.',
 b_salon_nf:'Салон не найден. Проверьте ссылку.',b_loading:'Загружаем…',b_err_net:'Нет связи с сервером. Попробуйте ещё раз.',
 m_online:'Онлайн-запись',m_more:'Меню',a_month:'Месяц',a_clients_n:'Клиентов',a_repeat:'Повторные визиты',a_repeat_s:'вернулись повторно',a_load_staff:'Загрузка мастеров',
 o_t:'Ссылка для клиентов',o_s:'Разместите её в Instagram, 2ГИС, WhatsApp и Google Картах. Клиент записывается без регистрации.',
 o_qr:'QR-код для стойки и визиток',o_png:'Скачать PNG',o_svg:'Скачать SVG',o_texts:'Готовые тексты',o_preview:'Как видит клиент',
 o_demo_warn:'Сейчас демо-режим: запись по этой ссылке сохранится только в браузере клиента и не попадёт в вашу панель. Чтобы записи приходили с любых телефонов, подключите Supabase (раздел «Статус и архитектура»).',
 o_share_warn:'Ссылка ведёт на этот артефакт. Чтобы её открыли клиенты, опубликуйте артефакт по ссылке через кнопку «Поделиться» в claude.ai.',
 o_bio:'Для шапки Instagram',o_wa:'Для рассылки в WhatsApp',
 i_not_connected:'Не подключено',i_queue_test:'Формировать тестовые сообщения в очереди',i_how:'Как подключить',
 sys_mode:'Режим данных',sys_mode_demo:'Демо: localStorage этого браузера',sys_mode_sb:'Supabase',sys_sb_off:'Supabase не подключён',
 a_dl_fail:'Не удалось сохранить файл',g_system:'Система',brand_line:'«Кезек» — по-казахски «очередь»',a_roles:'Роли и доступ',a_month_rev:'выручка',
});
Object.assign(T.kk,{nav_try:"Салонды қосу",hero_cta:"Салонды қосу",hero_note:"Қолма-қол немесе аударыммен төлеу · 15 минутта өзіңіз баптайсыз",su_t:"Салоныңызды қосыңыз",su_s:"Өтінім қалдырыңыз — QEZEK менеджері хабарласып, төлемді қабылдайды және логин мен құпиясөз жібереді.",su_go:"Өтінім жіберу",how1:"Өтінім қалдырып, төлеңіз",how1d:"Қолма-қол немесе аударыммен — менеджер төлемді растап, жазылымды іске қосады.",how2:"Логин мен құпиясөз алыңыз",how2d:"Қолжетімділікті WhatsApp-қа жібереміз. Алғаш кіргенде құпиясөзді ауыстырасыз.",how3:"Баптап, жариялаңыз",how3d:"Шеберлер, қызметтер, бағалар, кесте — 4 қадам. Содан кейін клиенттерге сілтеме дайын.",fl1:"Өтінім",fl1d:"Сіз байланыс қалдырасыз — біз қоңырау шаламыз.",fl2:"Төлем және қолжетімділік",fl2d:"Менеджер есептік жазба құрып, логин мен құпиясөз жібереді.",fl3:"Өз бетінше баптау",fl3d:"Профильді толтырып, жазылу бетін жариялайсыз.",ld_name:"Атыңыз",ld_comment:"Пікір",ld_ok:"Өтінім жіберілді",ld_ok_s:"QEZEK менеджері жұмыс күні ішінде хабарласады.",ld_demo:"Демо: өтінім осы браузердегі суперәкімші панелінде көрінеді.",
 b_powered:'Онлайн-жазылу QEZEK арқылы жұмыс істейді',b_choose_time:'Уақытты таңдаңыз',b_assigned:'Шебер: {m}',b_any_note:'Бос шеберді таңдаймыз',
 b_manage_link:'Жазбаны басқару сілтемесі',b_manage_s:'Сақтап қойыңыз: ол арқылы қоңыраусыз болдырмауға немесе ауыстыруға болады.',b_copy_link:'Сілтемені көшіру',
 b_add_cal:'Күнтізбеге қосу',b_address:'Мекенжай',b_more:'Толығырақ',b_free_n:'{n} бос',b_wrong_link:'Сілтеме жарамсыз немесе жазба жойылған.',
 b_salon_nf:'Салон табылмады. Сілтемені тексеріңіз.',b_loading:'Жүктелуде…',b_err_net:'Сервермен байланыс жоқ. Қайталап көріңіз.',
 m_online:'Онлайн-жазылу',m_more:'Мәзір',a_month:'Ай',a_clients_n:'Клиенттер',a_repeat:'Қайта келулер',a_repeat_s:'қайта келді',a_load_staff:'Шеберлердің жүктемесі',
 o_t:'Клиенттерге арналған сілтеме',o_s:'Оны Instagram, 2ГИС, WhatsApp және Google Maps-та орналастырыңыз. Клиент тіркелусіз жазылады.',
 o_qr:'Тіреуге және визиткаға QR-код',o_png:'PNG жүктеу',o_svg:'SVG жүктеу',o_texts:'Дайын мәтіндер',o_preview:'Клиент қалай көреді',
 o_demo_warn:'Қазір демо-режим: бұл сілтеме арқылы жазба тек клиенттің браузерінде сақталады және сіздің панельге түспейді. Жазбалар кез келген телефоннан келуі үшін Supabase қосыңыз («Күйі және архитектура» бөлімі).',
 o_share_warn:'Сілтеме осы артефактқа апарады. Клиенттер ашуы үшін claude.ai-дағы «Бөлісу» батырмасы арқылы артефактты сілтеме бойынша жариялаңыз.',
 o_bio:'Instagram профиліне',o_wa:'WhatsApp таратылымына',
 i_not_connected:'Қосылмаған',i_queue_test:'Кезекте сынақ хабарламаларын құру',i_how:'Қалай қосуға болады',
 sys_mode:'Деректер режимі',sys_mode_demo:'Демо: осы браузердің localStorage',sys_mode_sb:'Supabase',sys_sb_off:'Supabase қосылмаған',
 a_dl_fail:'Файлды сақтау мүмкін болмады',g_system:'Жүйе',brand_line:'QEZEK — «кезек» сөзінен',a_roles:'Рөлдер мен рұқсаттар',a_month_rev:'табыс',
});
function lsGet(k){try{const v=localStorage.getItem(k);return v==null?null:JSON.parse(v)}catch(e){return MEM[k]??null}}
function lsSet(k,v){MEM[k]=v;try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
function lsDel(k){delete MEM[k];try{localStorage.removeItem(k)}catch(e){}}
const MEM={};
QZ.lang=lsGet('qz:lang')||'ru';
QZ.t=(k,v)=>{let s=(T[QZ.lang]&&T[QZ.lang][k])??T.ru[k]??k;if(v)s=s.replace(/\{(\w+)\}/g,(_,x)=>v[x]??'');return s};
QZ.loc=()=>QZ.lang==='kk'?'kk-KZ':'ru-RU';
QZ.fmtDate=(s,o)=>QZ.parse(s).toLocaleDateString(QZ.loc(),o||{day:'numeric',month:'long'});
QZ.applyI18n=(root=document)=>{
 root.querySelectorAll('[data-i]').forEach(e=>e.textContent=QZ.t(e.dataset.i));
 root.querySelectorAll('[data-ph]').forEach(e=>e.placeholder=QZ.t(e.dataset.ph));
 document.documentElement.lang=QZ.lang==='kk'?'kk':'ru';
 document.querySelectorAll('[data-lang]').forEach(b=>b.classList.toggle('on',b.dataset.lang===QZ.lang));
};
QZ.setLang=l=>{QZ.lang=l;lsSet('qz:lang',l);QZ.applyI18n();dispatchEvent(new Event('qz:lang'))};
QZ.theme=lsGet('qz:theme')||'dark';
QZ.applyTheme=()=>{document.documentElement.dataset.theme=QZ.theme;if(QZ.icon)document.querySelectorAll('[data-theme-toggle]').forEach(x=>{x.innerHTML=QZ.icon(QZ.theme==='dark'?'sun':'moon');x.setAttribute('aria-label',QZ.theme==='dark'?'Светлая тема':'Тёмная тема')})};
QZ.toggleTheme=()=>{QZ.theme=QZ.theme==='dark'?'light':'dark';lsSet('qz:theme',QZ.theme);QZ.applyTheme()};
QZ.applyTheme();
QZ.bindChrome=()=>{
 document.querySelectorAll('[data-lang]').forEach(b=>b.addEventListener('click',()=>QZ.setLang(b.dataset.lang)));
 document.querySelectorAll('[data-theme-toggle]').forEach(b=>b.addEventListener('click',QZ.toggleTheme));
 QZ.applyI18n();
};
QZ.toast=msg=>{const d=document.createElement('div');d.className='toast';d.setAttribute('role','status');d.textContent=msg;document.body.appendChild(d);setTimeout(()=>d.remove(),2600)};
QZ.copy=async txt=>{try{await navigator.clipboard.writeText(txt);QZ.toast(QZ.t('a_copied'))}catch(e){QZ.modal(`<h3>${QZ.t('a_copy')}</h3><textarea class="in" readonly rows="6">${QZ.esc(txt)}</textarea><div class="acts"><button class="btn" data-close>${QZ.t('a_close')}</button></div>`)}};
QZ.modal=(html,onBind)=>{
 const bg=document.createElement('div');bg.className='modal-bg';bg.innerHTML=`<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
 const close=()=>{bg.remove();removeEventListener('keydown',esc)};const esc=e=>{if(e.key==='Escape')close()};
 bg.addEventListener('click',e=>{if(e.target===bg||e.target.closest('[data-close]'))close()});addEventListener('keydown',esc);
 document.body.appendChild(bg);const m=bg.firstElementChild;onBind&&onBind(m,close);const f=m.querySelector('input,select,textarea');f&&f.focus();return close;
};

/* ---------- avatars (generated illustrated portraits) ---------- */
QZ.avatar=seed=>{let h=7;for(const c of String(seed))h=(h*31+c.charCodeAt(0))>>>0;
 const bg=['#2E3A24','#3A2E2A','#24303A','#36302A','#2F2A3A','#25352F'][h%6],sk=['#EFC9A4','#DDA77E','#C98D62','#A9714B','#F3D8BC'][(h>>3)%5],hr=['#17120E','#3B2618','#5C3A21','#262626','#8A5A32','#C9A06A'][(h>>6)%6],sh=['#C4F36B','#E8E8E8','#5B6BFF','#FF8A5B','#2A2D34','#7BD3C4'][(h>>9)%6],st=(h>>12)%4;
 const cap=`<path d="M33.5 47c-1.2-15.5 6.5-23 16.5-23s17.7 7.5 16.5 23c-3.2-6.5-8.4-9.5-16.5-9.5S36.7 40.5 33.5 47z" fill="${hr}"/>`;
 const back=st===1?`<path d="M31 52c0-20 8.5-30 19-30s19 10 19 30v24H31z" fill="${hr}"/>`:'';
 const extra=st===2?`<circle cx="50" cy="21" r="7.5" fill="${hr}"/>`:st===3?`<path d="M34.5 54c1 12.5 7 18 15.5 18s14.5-5.5 15.5-18c-3.2 5-8.5 7.5-15.5 7.5S37.7 59 34.5 54z" fill="${hr}"/>`:'';
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${bg}"/><path d="M16 100c2-17 15.5-26 34-26s32 9 34 26z" fill="${sh}"/><path d="M43 64h14v12c-2 2.5-4.5 3.5-7 3.5s-5-1-7-3.5z" fill="${sk}"/>${back}<ellipse cx="34" cy="52" rx="3.2" ry="4.6" fill="${sk}"/><ellipse cx="66" cy="52" rx="3.2" ry="4.6" fill="${sk}"/><ellipse cx="50" cy="50" rx="16" ry="19.5" fill="${sk}"/><circle cx="44" cy="51" r="1.6" fill="#1b1612" opacity=".75"/><circle cx="56" cy="51" r="1.6" fill="#1b1612" opacity=".75"/>${cap}${extra}</svg>`;
 return 'data:image/svg+xml,'+encodeURIComponent(svg)};
QZ.photo=s=>s.photo||QZ.avatar(s.id+s.name);
QZ.resizeImage=(file,max=320,square=true)=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>{const im=new Image();im.onload=()=>{const c=document.createElement('canvas');let sx=0,sy=0,sw=im.width,sh=im.height;if(square){const sz=Math.min(sw,sh);sx=(sw-sz)/2;sy=(sh-sz)/2;sw=sh=sz}const k=Math.min(1,max/Math.max(sw,sh));c.width=Math.round(sw*k);c.height=Math.round(sh*k);c.getContext('2d').drawImage(im,sx,sy,sw,sh,0,0,c.width,c.height);res(c.toDataURL('image/jpeg',.82))};im.onerror=rej;im.src=r.result};r.onerror=rej;r.readAsDataURL(file)});

/* ---------- multi-tenant demo store ---------- */
/* old saved data keeps loading: fill fields added in later versions */
function migrate(t){for(const b of t.bookings)if(!b.tok)b.tok=QZ.token();for(const s of t.services)if(s.desc==null)s.desc='';for(const m of t.staff)if(m.bio==null)m.bio='';t.outbox=t.outbox||[];const st=t.settings;for(const k of['owner','whatsapp','instagram','telegram','logo'])if(st[k]==null)st[k]='';if(!Array.isArray(st.photos))st.photos=[];return t}
const REG='qz:v1:tenants',TK=id=>'qz:v1:tenant:'+id;
const week=(from,to,off=[0])=>[0,1,2,3,4,5,6].map(d=>({on:!off.includes(d),from,to,bf:'',bt:''}));
function rng(seed){let s=seed>>>0;return()=>((s=(s*1664525+1013904223)>>>0)/4294967296)}
function blankSettings(o){return Object.assign({publicId:'',owner:'',whatsapp:'',instagram:'',telegram:'',logo:'',photos:[],name:'',slug:'',city:'Астана',address:'',phone:'',desc:'',open:'09:00',close:'21:00',step:30,notice:1,horizon:30,autoConfirm:true,cancelH:3,lang:'ru',plan:'pro',
 integrations:{whatsapp:{enabled:false,phoneId:'',token:''},telegram:{enabled:false,token:'',chat:''}},
 templates:{created:'Здравствуйте, {name}! Вы записаны в {salon} на {date} в {time}: {service}, мастер {master}. Код записи {code}. Отменить или перенести: {link}',
  cancelled:'{name}, ваша запись в {salon} на {date} в {time} отменена. Записаться снова: {link}',
  moved:'{name}, ваша запись перенесена на {date} в {time}, мастер {master}. Код {code}.',
  reminder:'Напоминаем: сегодня в {time} вас ждёт {master} в {salon}, {address}.'}},o)}
function seedTenant(kind){
 const id='t_'+QZ.uid();const R=rng(kind==='barber'?42:77);
 const barber=kind==='barber';
 const settings=blankSettings(barber?{publicId:'a8f2k9',owner:'Ерлан Сапаров',whatsapp:'77011234567',instagram:'barber.britva',name:'Barber Britva',slug:'britva-astana',city:'Астана',address:'пр. Мангилик Ел, 25',phone:'77011234567',desc:'Мужские стрижки и уход за бородой',open:'10:00',close:'21:00'}
  :{publicId:'c9d5p2',owner:'Динара Ахметова',instagram:'lotus.beauty.almaty',name:'Lotus Beauty',slug:'lotus-almaty',city:'Алматы',address:'ул. Сатпаева, 30а',phone:'77071234567',desc:'Стрижки, окрашивание и маникюр',open:'09:00',close:'20:00',autoConfirm:false});
 const services=(barber?[['Мужская стрижка','Стрижки',45,6000],['Стрижка + борода','Стрижки',75,9000],['Оформление бороды','Борода',30,4000],['Детская стрижка','Стрижки',30,4500],['Камуфляж седины','Уход',30,5000],['Королевское бритьё','Борода',45,6500]]
  :[['Женская стрижка','Волосы',60,8000],['Окрашивание в один тон','Волосы',120,18000],['Укладка','Волосы',45,6000],['Маникюр с покрытием','Ногти',90,7000],['Педикюр','Ногти',90,9000],['Брови: коррекция и окрашивание','Брови',45,5000]])
  .map(([name,cat,dur,price],i)=>({id:'s_'+QZ.uid(),name,cat,dur,price,online:true,desc:(barber?['Консультация, мытьё головы, стрижка ножницами и машинкой, укладка.','Стрижка и полное оформление бороды с горячим полотенцем.','Форма бороды и усов, контур опасной бритвой.','Для мальчиков до 12 лет.','Тонирование седины за 10 минут, естественный оттенок.','Бритьё опасной бритвой с распариванием и уходом.']:['Стрижка с мытьём и укладкой феном.','Стойкое окрашивание по всей длине, уход после.','Укладка на брашинг или локоны.','Аппаратный маникюр и покрытие гель-лаком.','Аппаратный педикюр, покрытие по желанию.','Коррекция формы и окрашивание хной или краской.'])[i]||''}));
 const staffN=barber?[['Арман','Топ-барбер'],['Даурен','Барбер'],['Тимур','Барбер'],['Санжар','Младший барбер']]:[['Айгерим','Стилист'],['Динара','Колорист'],['Мадина','Мастер маникюра']];
 const colors=['#C4F36B','#7AA7FF','#FFB86B','#E58BFF','#6BE3D4'];
 const staff=staffN.map(([name,role],i)=>{const st={id:'m_'+QZ.uid()+i,name,role,bio:'',phone:'',color:colors[i],active:true,photo:'',
  services:services.filter((s,j)=>barber||(i===2?s.cat!=='Волосы':s.cat==='Волосы'||(i===0&&s.cat==='Брови'))).map(s=>s.id),
  schedule:week(settings.open,settings.close,i%2?[1]:[0]),off:[]};st.schedule.forEach(d=>{d.bf='14:00';d.bt='15:00'});return st});
 const names=barber?['Ерлан','Нурлан','Азамат','Алихан','Бекзат','Данияр','Максат','Олжас','Руслан','Ержан','Асхат','Ильяс','Канат','Марат','Тимур','Әли','Дмитрий','Сергей']:['Аружан','Айдана','Камила','Жанна','Мадина','Асель','Дана','Алия','Гульнара','Әсем','Екатерина','Анна','Лаура','Сабина'];
 const clients=names.map((n,i)=>({id:'c_'+QZ.uid()+i,name:n,phone:'77'+String(Math.floor(R()*1e9)).padStart(9,'0').replace(/^./,d=>'0157'[Math.floor(R()*4)]),note:'',created:QZ.addDays(QZ.today(),-60+i)}));
 const bookings=[];const t0=QZ.today();
 for(let d=-30;d<=7;d++){const date=QZ.addDays(t0,d);const wd=QZ.parse(date).getDay();
  for(const m of staff){const sch=m.schedule[wd];if(!sch.on)continue;let t=QZ.toMin(sch.from);const end=QZ.toMin(sch.to);
   while(t<end){const fill=d<0?.62:d===0?.55:.35-d*.03;const sid=m.services[Math.floor(R()*m.services.length)];const s=services.find(x=>x.id===sid);
    if(t+s.dur>end)break;if(sch.bf&&t<QZ.toMin(sch.bt)&&t+s.dur>QZ.toMin(sch.bf)){t=QZ.toMin(sch.bt);continue}
    if(R()<fill){const c=clients[Math.floor(R()*clients.length)];let status='confirmed';
     if(d<0||(d===0&&t+s.dur<QZ.nowMin()))status=R()<.08?'noshow':R()<.06?'cancelled':'done';else if(!settings.autoConfirm&&R()<.4)status='pending';
     bookings.push({id:'b_'+QZ.uid()+bookings.length,code:QZ.code(),tok:QZ.token(),tenant:id,clientId:c.id,staffId:m.id,serviceId:s.id,date,start:t,dur:s.dur,price:s.price,status,source:R()<.6?'online':'admin',note:'',created:Date.now()});t+=s.dur}
    else t+=settings.step}}}
 return{id,settings,services,staff,clients,bookings,outbox:[]};
}
const Demo={
 kind:'demo',
 registry(){let r=lsGet(REG);if(!r||!r.length){const a=seedTenant('barber'),b=seedTenant('beauty');[a,b].forEach(t=>lsSet(TK(t.id),t));r=[a,b].map(t=>({id:t.id,slug:t.settings.slug,publicId:t.settings.publicId,name:t.settings.name,city:t.settings.city}));lsSet(REG,r);lsSet('qz:v1:current',a.id)}return r},
 bySlug(key){const r=this.registry();return r.find(x=>x.publicId===key)||r.find(x=>x.slug===key)||null},
 publicIdTaken(id){return this.registry().some(x=>x.publicId===id)},
 slugFree(slug,except){return !!slug&&!this.registry().some(x=>x.slug===slug&&x.id!==except)},
 load(id){const t=lsGet(TK(id));return t&&t.id===id?migrate(t):null},
 save(t){lsSet(TK(t.id),t);const r=this.registry();const e=r.find(x=>x.id===t.id);if(e){e.slug=t.settings.slug;e.publicId=t.settings.publicId;e.name=t.settings.name;e.city=t.settings.city;lsSet(REG,r)}},
 create({name,city,phone,slug}){const t={id:'t_'+QZ.uid(),settings:blankSettings({name,city,phone:QZ.normPhone(phone),slug}),services:[],staff:[],clients:[],bookings:[],outbox:[]};
  lsSet(TK(t.id),t);const r=this.registry();r.push({id:t.id,slug,name,city});lsSet(REG,r);return t},
 reset(){for(const x of this.registry())lsDel(TK(x.id));lsDel(REG);lsDel('qz:v1:current');lsDel('qz:v1:platform');lsDel('qz:v1:session');lsDel('qz:v1:super');return this.registry()},
 current(){const r=this.registry();const c=lsGet('qz:v1:current');return(r.find(x=>x.id===c)||r[0]).id},
 setCurrent(id){lsSet('qz:v1:current',id)},
};
QZ.store=Demo;
QZ._ls={get:lsGet,set:lsSet,del:lsDel};QZ._blankSettings=blankSettings;
QZ.defaultTemplates=blankSettings({}).templates;
/* REST contract for the real backend (ApiAdapter). Every route is scoped to the tenant from the JWT; tenant_id is never taken from the client. */
/* ТЗ 5.3 → реализация на Supabase (PostgREST RPC /rest/v1/rpc/<функция>; доступ проверяет база) */
QZ.API=[
 ['GET','/api/v1/public/shops/{publicId}','rpc public_salon(p_slug=publicId): сведения, флаги published/open'],
 ['GET','/api/v1/public/shops/{publicId}/masters','там же: staff (только активные мастера)'],
 ['GET','/api/v1/public/shops/{publicId}/services','там же: services (только онлайн-услуги)'],
 ['GET','/api/v1/public/shops/{publicId}/slots','там же: busy + графики; свободное время считает клиент, база перепроверяет при записи'],
 ['POST','/api/v1/public/shops/{publicId}/bookings','rpc public_create_booking: booking_open(), мастер и услуга этого барбершопа, EXCLUDE'],
 ['GET','/api/v1/admin/online-booking','rpc shop_online_booking: publicId, bookingUrl, статусы, bookingAvailable'],
 ['GET','/api/v1/admin/online-booking/qr','QR строится в браузере из bookingUrl (хранить не нужно)'],
 ['POST','/api/v1/admin/shop/publish','rpc shop_publish(p_on=true): 8 условий из 3.4'],
 ['PATCH','/api/v1/super-admin/barbershops/{id}/online-booking','rpc sa_set_booking (только суперадмин)'],
 ['POST','(суперадмин) создать барбершоп','Edge Function qezek-admin: Auth-пользователь + sa_create_shop → public_id'],
];

/* ---------- scheduling engine ---------- */
const LIVE=b=>b.status!=='cancelled'&&b.status!=='noshow';
QZ.LIVE=LIVE;
QZ.staffDay=(m,date)=>{if(!m||!m.active||(m.off||[]).includes(date))return null;const s=m.schedule[QZ.parse(date).getDay()];return s&&s.on?s:null};
QZ.isFree=(t,staffId,date,start,dur,ignoreId)=>{
 const m=t.staff.find(x=>x.id===staffId);const s=QZ.staffDay(m,date);if(!s)return false;
 if(start<QZ.toMin(s.from)||start+dur>QZ.toMin(s.to))return false;
 if(s.bf&&s.bt&&start<QZ.toMin(s.bt)&&start+dur>QZ.toMin(s.bf))return false;
 return !t.bookings.some(b=>b.id!==ignoreId&&b.staffId===staffId&&b.date===date&&LIVE(b)&&start<b.start+b.dur&&start+dur>b.start)};
QZ.overlaps=(t,staffId,date,start,dur,ignoreId)=>t.bookings.some(b=>b.id!==ignoreId&&b.staffId===staffId&&b.date===date&&LIVE(b)&&start<b.start+b.dur&&start+dur>b.start);
/* returns [{min, staff:[ids]}] for online booking */
QZ.slots=(t,date,serviceId,staffId,ignoreId)=>{
 const svc=t.services.find(s=>s.id===serviceId);if(!svc)return[];
 const st=t.settings;const step=+st.step||30;
 const minStart=date===QZ.today()?QZ.nowMin()+(+st.notice||0)*60:-1;
 if(date>QZ.addDays(QZ.today(),+st.horizon||30)||date<QZ.today())return[];
 const ms=t.staff.filter(m=>m.active&&m.services.includes(serviceId)&&(!staffId||m.id===staffId));
 const map=new Map();
 for(const m of ms){const s=QZ.staffDay(m,date);if(!s)continue;
  for(let x=QZ.toMin(s.from);x+svc.dur<=QZ.toMin(s.to);x+=step){if(x<minStart)continue;if(QZ.isFree(t,m.id,date,x,svc.dur,ignoreId)){if(!map.has(x))map.set(x,[]);map.get(x).push(m.id)}}}
 return[...map.entries()].sort((a,b)=>a[0]-b[0]).map(([min,staff])=>({min,staff}))};

/* ---------- booking operations (same rules for client page and admin) ---------- */
QZ.findClient=(t,phone)=>{const p=QZ.normPhone(phone);return p?t.clients.find(c=>QZ.normPhone(c.phone)===p):null};
QZ.ops={
 create(t,{serviceId,staffId,date,start,name,phone,note,source,status,force}){
  const svc=t.services.find(s=>s.id===serviceId);if(!svc)throw new Error('service');
  if(source==='online'&&QZ._acc){const a=QZ._acc(t.id);if(a&&!QZ.gate(t,a).ok)throw new Error('closed')}
  /* online: must fit the schedule; staff booking by hand may go outside hours but never overlap */
  if(!force&&(source==='online'?!QZ.isFree(t,staffId,date,start,svc.dur):QZ.overlaps(t,staffId,date,start,svc.dur)))throw new Error('taken');
  let c=QZ.findClient(t,phone);if(!c&&!phone)c=t.clients.find(x=>x.name.toLowerCase()===String(name).trim().toLowerCase());
  if(!c){c={id:'c_'+QZ.uid(),name:String(name).trim(),phone:QZ.normPhone(phone),note:'',created:QZ.today()};t.clients.push(c)}else if(name&&source==='online')c.name=String(name).trim();
  const b={id:'b_'+QZ.uid(),code:QZ.code(),tok:QZ.token(),tenant:t.id,clientId:c.id,staffId,serviceId,date,start,dur:svc.dur,price:svc.price,status:status||(source==='online'&&!t.settings.autoConfirm?'pending':'confirmed'),source:source||'admin',note:note||'',created:Date.now()};
  t.bookings.push(b);QZ.notify(t,'created',b);QZ.store.save(t);QZ.remote('booking',t,{booking:b,client:c});return b},
 update(t,id,patch,{force}={}){const b=t.bookings.find(x=>x.id===id);if(!b)throw new Error('nf');
  const n={...b,...patch};if(patch.serviceId&&patch.serviceId!==b.serviceId){const s=t.services.find(x=>x.id===patch.serviceId);n.dur=s.dur;if(patch.price==null)n.price=s.price}
  const moved=n.date!==b.date||n.start!==b.start||n.staffId!==b.staffId;
  if(moved&&LIVE(n)&&!force&&QZ.overlaps(t,n.staffId,n.date,n.start,n.dur,id))throw new Error('taken');
  Object.assign(b,n);if(moved)QZ.notify(t,'moved',b);if(patch.status==='cancelled')QZ.notify(t,'cancelled',b);QZ.store.save(t);QZ.remote('booking',t,{booking:b});return b},
 findByToken(t,tok){return t.bookings.find(x=>x.tok&&x.tok===tok)||null},
 cancel(t,id){return this.update(t,id,{status:'cancelled'})},
 findByCode(t,code,phone){const b=t.bookings.find(x=>x.code===String(code).trim().toUpperCase());if(!b)return null;const c=t.clients.find(x=>x.id===b.clientId);return c&&QZ.normPhone(c.phone)===QZ.normPhone(phone)?b:null},
};

/* ---------- notifications: adapter layer for WhatsApp Business API / Telegram Bot API ---------- */
QZ.render=(tpl,t,b)=>{const c=t.clients.find(x=>x.id===b.clientId)||{},m=t.staff.find(x=>x.id===b.staffId)||{},s=t.services.find(x=>x.id===b.serviceId)||{};
 const v={name:c.name,salon:t.settings.name,date:QZ.fmtDate(b.date),time:QZ.hm(b.start),service:s.name,master:m.name,code:b.code,address:t.settings.address,link:b.tok?QZ.manageUrl(b.tok):QZ.publicUrl(t.settings.publicId)};
 return String(tpl||'').replace(/\{(\w+)\}/g,(_,k)=>v[k]??'')};
QZ.channels={
 whatsapp:{label:'WhatsApp',send:(cfg,to,text)=>({status:'demo',request:{url:`https://graph.facebook.com/v20.0/${cfg.phoneId||'{phone_number_id}'}/messages`,body:{messaging_product:'whatsapp',to,type:'text',text:{body:text}}}})},
 telegram:{label:'Telegram',send:(cfg,to,text)=>({status:'demo',request:{url:'https://api.telegram.org/bot{token}/sendMessage',body:{chat_id:to||'{chat_id}',text}}})},
};
QZ.notify=(t,ev,b)=>{if(QZ.mode==='supabase')return;/* on the server a DB trigger fills message_outbox */const ig=t.settings.integrations||{};const c=t.clients.find(x=>x.id===b.clientId)||{};
 for(const ch of Object.keys(QZ.channels)){if(!ig[ch]||!ig[ch].enabled)continue;
  const text=QZ.render(t.settings.templates[ev],t,b);const r=QZ.channels[ch].send(ig[ch],c.phone,text);
  t.outbox.unshift({id:QZ.uid(),ts:Date.now(),channel:ch,event:ev,to:c.phone,text,status:r.status,request:r.request});}
 t.outbox=t.outbox.slice(0,100)};

/* ---------- config, mode, public links ---------- */
QZ.cfg=window.QEZEK_CONFIG||{};
QZ.mode=QZ.cfg.supabaseUrl&&QZ.cfg.supabaseAnonKey?'supabase':'demo';
QZ.inSandbox=/claudeusercontent|claude\.ai/.test(location.hostname)||location.protocol==='blob:';
/* individual shop link: built only from the immutable publicId, so renaming the shop never breaks printed QR codes */
const localBook=()=>{try{return new URL('book.html',location.href).href}catch(e){return'book.html'}};
QZ.publicUrl=pid=>QZ.cfg.shopUrl?QZ.cfg.shopUrl.replace('{id}',pid):localBook()+'#'+pid;
QZ.masterUrl=(pid,mid)=>QZ.cfg.shopUrl&&!QZ.cfg.shopUrl.includes('#')?QZ.publicUrl(pid)+'/master/'+encodeURIComponent(mid):QZ.publicUrl(pid)+'-master-'+String(mid).replace(/[^a-z0-9]/gi,'').toLowerCase();
QZ.manageUrl=tok=>QZ.cfg.manageUrl?QZ.cfg.manageUrl.replace('{token}',tok):localBook()+'#m-'+tok;
QZ.newPublicId=taken=>{const a='abcdefghjkmnpqrstuvwxyz23456789';for(;;){const r=new Uint8Array(6);try{crypto.getRandomValues(r)}catch(e){for(let i=0;i<6;i++)r[i]=Math.random()*256}const id=[...r].map(x=>a[x%a.length]).join('');if(/[a-z]/.test(id)&&/\d/.test(id)&&!(taken&&taken(id)))return id}};
QZ.localBookUrl=hash=>'book.html#'+hash;
/* write-through hook: demo = nothing to do (already saved to localStorage); supabase = backend.js replaces it */
QZ.remote=()=>{};
/* semantic saves used by the admin panel (one place to switch storage) */
/* each call returns the server write (Promise) so a flow can await it; QZ.flush waits for all pending writes */
QZ._pend=new Set();const track=p=>{if(p&&p.then){QZ._pend.add(p);p.finally(()=>QZ._pend.delete(p))}return p};
QZ.flush=()=>Promise.all([...QZ._pend]);
QZ.sync={
 settings(t){QZ.store.save(t);return track(QZ.remote('settings',t,{}))},
 staff(t,m){QZ.store.save(t);return track(QZ.remote('staff',t,{staff:m}))},
 removeStaff(t,id){QZ.store.save(t);return track(QZ.remote('removeStaff',t,{id}))},
 service(t,s){QZ.store.save(t);return track(QZ.remote('service',t,{service:s}))},
 removeService(t,id){QZ.store.save(t);return track(QZ.remote('removeService',t,{id}))},
 client(t,c){QZ.store.save(t);return track(QZ.remote('client',t,{client:c}))},
 local(t){QZ.store.save(t)},
};
/* async facade for the public booking page: same calls for demo and Supabase */
QZ.api={
 async salon(slug){const r=QZ.store.bySlug(slug);const t=r?QZ.store.load(r.id):null;if(t)QZ.api._mark(t);return t},
 _mark(t){const a=QZ._acc&&QZ._acc(t.id);t._open=a?QZ.gate(t,a).ok:true;t._published=a?(a.pub==='PUBLISHED'&&a.profile==='COMPLETED'):true;return t},
 async byToken(tok){for(const r of QZ.store.registry()){const t=QZ.store.load(r.id);const b=t&&QZ.ops.findByToken(t,tok);if(b)return{t:QZ.api._mark(t),b}}return null},
 async create(t,args){return QZ.ops.create(t,{...args,source:'online'})},
 async cancel(t,b){return QZ.ops.cancel(t,b.id)},
 async move(t,b,patch){return QZ.ops.update(t,b.id,patch)},
};

/* ---------- analytics ---------- */
QZ.workMin=(m,date)=>{const s=QZ.staffDay(m,date);if(!s)return 0;let w=QZ.toMin(s.to)-QZ.toMin(s.from);if(s.bf&&s.bt)w-=QZ.toMin(s.bt)-QZ.toMin(s.bf);return Math.max(0,w)};
QZ.load=(t,staffIds,from,to)=>{let w=0,b=0;for(let d=from;d<=to;d=QZ.addDays(d,1))for(const m of t.staff)if(staffIds.includes(m.id))w+=QZ.workMin(m,d);
 for(const x of t.bookings)if(x.date>=from&&x.date<=to&&staffIds.includes(x.staffId)&&LIVE(x))b+=x.dur;return w?Math.min(100,Math.round(b/w*100)):0};
QZ.stats=(t,from,to)=>{
 const B=t.bookings.filter(b=>b.date>=from&&b.date<=to),done=B.filter(b=>b.status==='done');
 const revenue=done.reduce((s,b)=>s+b.price,0);
 const planned=B.filter(b=>['pending','confirmed','arrived'].includes(b.status)).reduce((s,b)=>s+b.price,0);
 const bad=B.filter(b=>b.status==='cancelled'||b.status==='noshow').length;
 const first={};for(const b of t.bookings)if(b.status==='done'&&(!first[b.clientId]||b.date<first[b.clientId]))first[b.clientId]=b.date;
 const served=[...new Set(done.map(b=>b.clientId))];
 const returning=served.filter(id=>first[id]<from||done.filter(b=>b.clientId===id).length>1).length;
 const newc=served.filter(id=>first[id]>=from&&first[id]<=to).length;
 return{B,done,revenue,planned,bad,clients:served.length,newc,returning,repeatPct:served.length?Math.round(returning/served.length*100):0,
  avg:done.length?revenue/done.length:0,cancelPct:B.length?Math.round(bad/B.length*100):0,count:B.filter(LIVE).length,load:QZ.load(t,t.staff.map(m=>m.id),from,to)}};

/* ---------- files: downloads capability with honest fallback ---------- */
QZ.download=async(filename,data,fallbackText)=>{
 let dl=null;try{dl=window.claude&&await window.claude.use('downloads')}catch(e){}
 if(dl){try{await dl.save({filename,data});return true}catch(e){if(e&&e.code==='declined')return false}}
 if(!QZ.inSandbox){try{const u=URL.createObjectURL(data instanceof Blob?data:new Blob([data]));const a=document.createElement('a');a.href=u;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);return true}catch(e){}}
 if(fallbackText){QZ.copy(fallbackText);return false}
 QZ.toast(QZ.t('a_dl_fail'));return false};
/* resolves true only where a save can really happen (hide file buttons otherwise) */
let dlP=null;QZ.canDownload=()=>dlP||(dlP=QZ.inSandbox?Promise.race([(async()=>{try{return!!(window.claude&&await window.claude.use('downloads'))}catch(e){return false}})(),new Promise(r=>setTimeout(()=>r(false),5000))]):Promise.resolve(true));
QZ.ics=(t,b)=>{const s=t.services.find(x=>x.id===b.serviceId)||{},m=t.staff.find(x=>x.id===b.staffId)||{};
 const dt=(d,min)=>d.replace(/-/g,'')+'T'+QZ.hm(min).replace(':','')+'00';const esc=x=>String(x||'').replace(/[,;\\]/g,m=>'\\'+m).replace(/\n/g,'\\n');
 return['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//QEZEK//RU','BEGIN:VEVENT','UID:'+b.id+'@qezek','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z',
  'DTSTART:'+dt(b.date,b.start),'DTEND:'+dt(b.date,b.start+b.dur),'SUMMARY:'+esc(s.name+' — '+t.settings.name),'LOCATION:'+esc([t.settings.city,t.settings.address].filter(Boolean).join(', ')),
  'DESCRIPTION:'+esc((m.name?m.name+'. ':'')+QZ.t('b_code')+' '+b.code+'. '+(b.tok?QZ.manageUrl(b.tok):'')),'BEGIN:VALARM','TRIGGER:-PT2H','ACTION:DISPLAY','DESCRIPTION:'+esc(s.name),'END:VALARM','END:VEVENT','END:VCALENDAR'].join('\r\n')};

/* ---------- shared icons (stroke, 24px grid) ---------- */
QZ.I={
 check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',chevL:'<path d="M15 6l-6 6 6 6"/>',chevR:'<path d="M9 6l6 6-6 6"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',pin:'<path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
 cal:'<rect x="3" y="4.5" width="18" height="16" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',link:'<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
 copy:'<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',ext:'<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
 dl:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.6 3.2-6 6.5-6s6 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14c1.8.8 3 2.8 3.2 6"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',moon:'<path d="M20.5 13.5A8.5 8.5 0 1 1 10.5 3.5a6.5 6.5 0 0 0 10 10z"/>',
 menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',search:'<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',print:'<path d="M7 9V3.5h10V9M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/>',share:'<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',plus:'<path d="M12 5v14M5 12h14"/>',qr:'<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM18 14h2.5M14 18v2.5"/>',
 shield:'<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',spark:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
};
QZ.icon=(k,sz=18)=>`<svg class="i" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${QZ.I[k]||''}</svg>`;
/* brand mark: a short queue of three pills — "кезек" is Kazakh for "turn / queue" */
QZ.mark=(sz=28)=>`<svg class="mark" width="${sz}" height="${sz}" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--acc)"/><rect x="7" y="8.5" width="18" height="4" rx="2" fill="#101114"/><rect x="7" y="14.5" width="13" height="4" rx="2" fill="#101114" opacity=".7"/><rect x="7" y="20.5" width="8" height="4" rx="2" fill="#101114" opacity=".42"/></svg>`;
document.querySelectorAll('[data-mark]').forEach(e=>e.innerHTML=QZ.mark(+e.dataset.mark||28));
QZ.applyTheme();

/* =====================================================================
   PLATFORM: superadmin creates accounts, shop admin sets the shop up.
   Independent parameters per shop: profile (NOT_COMPLETED/COMPLETED),
   publication (DRAFT/PUBLISHED), subscription (ACTIVE/EXPIRED, from dates),
   access (FULL_ACCESS/READ_ONLY/BLOCKED). Demo keeps it in localStorage;
   backend.js replaces QZ.platform / QZ.account with Supabase calls.
   ===================================================================== */
const PK='qz:v1:platform',SK='qz:v1:session',SUK='qz:v1:super',L=QZ._ls;
const nowISO=()=>new Date().toISOString();
QZ.hash=async s=>{try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('qezek:'+s));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch(e){return'plain:'+s}};
QZ.tempPassword=()=>{const a='abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';const r=new Uint8Array(10);try{crypto.getRandomValues(r)}catch(e){for(let i=0;i<10;i++)r[i]=Math.random()*256}return[...r].map(x=>a[x%a.length]).join('').replace(/^(.{4})(.{3})/,'$1-$2-')};
QZ.addMonths=(ymd,m)=>{const d=QZ.parse(ymd);const day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+m);const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(day,last));return QZ.addDays(QZ.ymd(d),-1)};
QZ.subStatus=a=>a&&a.subEnd&&a.subEnd>=QZ.today()?'ACTIVE':'EXPIRED';
QZ.daysLeft=a=>a&&a.subEnd?Math.round((QZ.parse(a.subEnd)-QZ.parse(QZ.today()))/864e5):0;
QZ.stage=a=>!a.firstLoginAt?'AWAITING_LOGIN':a.profile==='COMPLETED'?'COMPLETED':'IN_SETUP';
QZ.shopTitle=(a,t)=>(t&&t.settings&&t.settings.name)||('Барбершоп №'+a.num);
/* required profile data (RQ.BB.02.07) */
QZ.profileChecks=t=>{const s=t.settings||{};const act=t.staff.filter(m=>m.active);
 return[['name','Наименование',!!(s.name||'').trim()],['owner','ФИО владельца',!!(s.owner||'').trim()],['city','Город',!!(s.city||'').trim()],['address','Адрес',!!(s.address||'').trim()],['phone','Контактный телефон',QZ.validPhone(s.phone)],
  ['staff','Хотя бы один активный мастер',act.length>0],['services','Хотя бы одна активная услуга',t.services.some(v=>v.online&&act.some(m=>m.services.includes(v.id)))],
  ['schedule','Расписание мастеров',act.some(m=>(m.schedule||[]).some(d=>d.on&&QZ.toMin(d.to)>QZ.toMin(d.from)))]].map(([k,l,ok])=>({k,l,ok}))};
/* section 6: all must hold for new client bookings */
QZ.gate=(t,a)=>{const p=Object.fromEntries(QZ.profileChecks(t).map(x=>[x.k,x.ok]));
 const items=[['sub','Подписка активна',QZ.subStatus(a)==='ACTIVE'],['profile','Первичная настройка завершена',a.profile==='COMPLETED'],['pub','Барбершоп опубликован',a.pub==='PUBLISHED'],
  ['staff','Есть активный мастер',p.staff],['services','Есть активная услуга',p.services],['schedule','Настроено расписание мастеров',p.schedule],['enabled','Онлайн-запись не отключена суперадминистратором',!a.bookingDisabled]].map(([k,l,ok])=>({k,l,ok}));
 return{ok:items.every(x=>x.ok),items}};

/* 3.4: all 8 must hold for the shop admin to publish */
QZ.publishChecks=(t,a)=>{const p=Object.fromEntries(QZ.profileChecks(t).map(x=>[x.k,x.ok]));const act=t.staff.filter(m=>m.active);
 return[['profile','Заполнены обязательные сведения о барбершопе',p.name&&p.owner&&p.city&&p.address&&p.phone],['staff','Добавлен хотя бы один активный мастер',p.staff],
  ['services','Добавлена хотя бы одна активная услуга',t.services.some(v=>v.online)],['link','Мастер связан с услугами',act.some(m=>m.services.some(id=>t.services.some(v=>v.id===id&&v.online)))],
  ['schedule','Настроено расписание мастеров',p.schedule],['sub','Подписка активна',QZ.subStatus(a)==='ACTIVE'],['edit','Есть право редактирования',a.access==='FULL_ACCESS'],
  ['enabled','Онлайн-запись не отключена суперадминистратором',!a.bookingDisabled]].map(([k,l,ok])=>({k,l,ok:!!ok}))};
/* 5.4: the same shape as GET /api/v1/admin/online-booking */
QZ.onlineStatus=(t,a)=>({barbershopId:+a.num,publicId:t.settings.publicId,bookingUrl:QZ.publicUrl(t.settings.publicId),profileStatus:a.profile,publicationStatus:a.pub,
 subscriptionStatus:QZ.subStatus(a),onlineBookingEnabled:!a.bookingDisabled,bookingAvailable:QZ.gate(t,a).ok,publishedAt:a.publishedAt||null});
/* salon hours per weekday = union of active masters' schedules */
QZ.shopHours=t=>[0,1,2,3,4,5,6].map(d=>{const on=t.staff.filter(m=>m.active).map(m=>(m.schedule||[])[d]).filter(x=>x&&x.on);
 if(!on.length)return{d,on:false};return{d,on:true,from:QZ.hm(Math.min(...on.map(x=>QZ.toMin(x.from)))),to:QZ.hm(Math.max(...on.map(x=>QZ.toMin(x.to))))}});

/* ---------- QR (vendor/qrcode.js must be loaded): SVG for screen, PNG and print poster ---------- */
QZ.qr=text=>{const q=qrcode(0,'M');q.addData(text);q.make();const n=q.getModuleCount();let p='';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))p+=`M${c},${r}h1v1h-1z`;
 return{q,n,text,svg:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 ${n+6} ${n+6}" shape-rendering="crispEdges"><rect x="-3" y="-3" width="${n+6}" height="${n+6}" fill="#fff"/><path d="${p}" fill="#101114"/></svg>`}};
const drawQr=(x,{q,n},ox,oy,size)=>{const cell=size/n;x.fillStyle='#101114';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))x.fillRect(Math.floor(ox+c*cell),Math.floor(oy+r*cell),Math.ceil(cell),Math.ceil(cell))};
QZ.qrPng=(qr,px=1024)=>{const cv=document.createElement('canvas');cv.width=cv.height=px;const x=cv.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,px,px);const m=Math.round(px*3/(qr.n+6));drawQr(x,qr,m,m,px-2*m);return new Promise(r=>cv.toBlob(r,'image/png'))};
/* A5 poster at 150 dpi (874×1240): name, "scan to book", QR, link */
QZ.qrPoster=async(qr,{name,url})=>{const W=874,H=1240,cv=document.createElement('canvas');cv.width=W;cv.height=H;const x=cv.getContext('2d');
 try{await document.fonts.ready}catch(e){}const F='Manrope, Inter, system-ui, sans-serif';
 x.fillStyle='#fff';x.fillRect(0,0,W,H);x.fillStyle='#101114';x.textAlign='center';
 const fit=(txt,max,size,weight)=>{let s=size;do{x.font=`${weight} ${s}px ${F}`;s-=2}while(x.measureText(txt).width>max&&s>20);return x.font};
 x.font=fit(name||'',W-120,64,800);x.fillText(name||'',W/2,150);
 x.font=`600 34px ${F}`;x.fillStyle='#4A4D55';x.fillText('Отсканируйте для онлайн-записи',W/2,210);
 const S=600,ox=(W-S)/2,oy=270;x.fillStyle='#C4F36B';x.fillRect(ox-24,oy-24,S+48,S+48);x.fillStyle='#fff';x.fillRect(ox-8,oy-8,S+16,S+16);drawQr(x,qr,ox,oy,S);
 x.fillStyle='#101114';x.font=fit(url,W-100,26,600);x.fillText(url,W/2,oy+S+90);
 x.font=`500 26px ${F}`;x.fillStyle='#6A6E76';x.fillText('Наведите камеру телефона на код · Сканерлеп жазылыңыз',W/2,oy+S+140);
 x.fillStyle='#101114';x.font=`800 30px ${F}`;x.fillText('QEZEK',W/2,H-70);
 return new Promise(r=>cv.toBlob(r,'image/png'))};
/* share: native sheet where the browser allows it, otherwise messenger links + copy */
QZ.share=async(url,title)=>{if(navigator.share&&!QZ.inSandbox){try{await navigator.share({title,url});return}catch(e){if(e&&e.name==='AbortError')return}}
 const txt=`${title} — онлайн-запись: ${url}`;
 QZ.modal(`<h3>Поделиться ссылкой</h3><div class="lnk" style="font:600 14px ui-monospace,monospace;padding:12px 14px;border-radius:12px;background:var(--bg2);border:1px solid var(--line);overflow-wrap:anywhere">${QZ.esc(url)}</div>
 <div style="display:grid;gap:8px"><a class="btn" href="https://wa.me/?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">WhatsApp</a><a class="btn" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}" target="_blank" rel="noopener">Telegram</a><button class="btn" id="shc">${QZ.icon('copy',16)}${QZ.esc(QZ.t('a_copy'))}</button></div>
 <div class="acts"><button class="btn pri" data-close>${QZ.esc(QZ.t('a_close'))}</button></div>`,(m)=>{m.querySelector('#shc').onclick=()=>QZ.copy(url)})};

function pf(){let p=L.get(PK);if(!p||!p.accounts){p={seq:122,accounts:{},leads:[],superHash:null};}
 // every shop in the registry gets an account (also shops created before this version)
 let changed=false;
 const regAll=QZ.store.registry();
 for(const r of regAll){if(r.publicId)continue;const t=QZ.store.load(r.id);if(!t)continue;if(!t.settings.publicId)t.settings.publicId=QZ.newPublicId(id=>regAll.some(x=>x.publicId===id));r.publicId=t.settings.publicId;L.set('qz:v1:tenant:'+t.id,t);L.set('qz:v1:tenants',regAll)}
 for(const r of QZ.store.registry()){if(p.accounts[r.id])continue;p.seq++;const num=String(p.seq).padStart(6,'0');
  const start=QZ.addDays(QZ.today(),-20);p.accounts[r.id]={tenantId:r.id,num,login:'barber_'+num,pwHash:null,demoPassword:'demo'+num.slice(-4),mustChange:false,role:'SHOP_ADMIN',
   createdAt:new Date(Date.now()-25*864e5).toISOString(),firstLoginAt:new Date(Date.now()-24*864e5).toISOString(),lastLoginAt:null,profile:'COMPLETED',setupStep:4,setupCompletedAt:new Date(Date.now()-23*864e5).toISOString(),
   pub:'PUBLISHED',publishedAt:new Date(Date.now()-23*864e5).toISOString(),subStart:start,subEnd:QZ.addMonths(start,1),access:'FULL_ACCESS',bookingDisabled:false,
   payments:[{id:QZ.uid(),ts:new Date(Date.now()-25*864e5).toISOString(),amount:12990,method:'transfer',months:1,from:start,to:QZ.addMonths(start,1),comment:'Демо-оплата'}],accessLog:[]};changed=true}
 if(!p.seeded){p.seeded=true;changed=true;
  // one fresh account that waits for its first login, as in the spec
  const r=mkShop(p,{amount:12990,method:'cash',months:1,start:QZ.today(),comment:'Демо: ожидает первичного входа'});r.acc.demoPassword=r.password;r.acc.pwHash='plain:'+r.password;}
 if(changed)L.set(PK,p);return p}
function savePf(p){L.set(PK,p)}
function mkShop(p,{amount,method,months,start,comment}){
 p.seq++;const num=String(p.seq).padStart(6,'0');const login='barber_'+num;const password=QZ.tempPassword();
 const reg=L.get('qz:v1:tenants')||[];const publicId=QZ.newPublicId(id=>reg.some(x=>x.publicId===id));
 const t={id:'t_'+QZ.uid(),settings:QZ._blankSettings({name:'',slug:'barber-'+num,publicId,city:'',phone:''}),services:[],staff:[],clients:[],bookings:[],outbox:[]};
 L.set('qz:v1:tenant:'+t.id,t);reg.push({id:t.id,slug:t.settings.slug,publicId,name:'',city:'',num});L.set('qz:v1:tenants',reg);
 const from=start||QZ.today(),to=QZ.addMonths(from,+months||1);
 const acc={tenantId:t.id,num,login,pwHash:null,mustChange:true,role:'SHOP_ADMIN',createdAt:nowISO(),firstLoginAt:null,lastLoginAt:null,profile:'NOT_COMPLETED',setupStep:0,setupCompletedAt:null,
  pub:'DRAFT',publishedAt:null,subStart:from,subEnd:to,access:'FULL_ACCESS',bookingDisabled:false,
  payments:[{id:QZ.uid(),ts:nowISO(),amount:+amount||0,method,months:+months||1,from,to,comment:comment||''}],accessLog:[{ts:nowISO(),field:'account',from:'',to:'ACTIVE · FULL_ACCESS',note:'Учётная запись создана'}]};
 p.accounts[t.id]=acc;return{acc,password,t}}
const accOf=tid=>pf().accounts[tid]||null;
QZ._acc=accOf;
const logAccess=(a,field,from,to,note)=>a.accessLog.unshift({ts:nowISO(),field,from:String(from),to:String(to),note:note||''});

/* ---- superadmin API (async: the Supabase version talks to the server) ---- */
QZ.platform={
 async superLogin(login,pw){const p=pf();if(!p.superHash)p.superHash=await QZ.hash('qezek2026');savePf(p);if(login.trim()!=='superadmin'||await QZ.hash(pw)!==p.superHash)throw new Error('bad_credentials');L.set(SUK,{ts:Date.now()});return true},
 superSession(){const s=L.get(SUK);return!!(s&&Date.now()-s.ts<12*3600e3)},
 superLogout(){L.del(SUK)},
 async list(){const p=pf();return Object.values(p.accounts).map(a=>({acc:a,t:QZ.store.load(a.tenantId)})).filter(x=>x.t).sort((x,y)=>y.acc.num.localeCompare(x.acc.num))},
 async get(tid){const a=accOf(tid);return a?{acc:a,t:QZ.store.load(tid)}:null},
 async createShop(form){const p=pf();const r=mkShop(p,form);r.acc.pwHash=await QZ.hash(r.password);savePf(p);return{tenantId:r.t.id,num:r.acc.num,login:r.acc.login,password:r.password,subEnd:r.acc.subEnd,publicId:r.t.settings.publicId,bookingUrl:QZ.publicUrl(r.t.settings.publicId)}},
 async addPayment(tid,{amount,method,months,comment}){const p=pf();const a=p.accounts[tid];const active=QZ.subStatus(a)==='ACTIVE';
  const from=active?QZ.addDays(a.subEnd,1):QZ.today();const to=QZ.addMonths(from,+months||1);
  a.payments.unshift({id:QZ.uid(),ts:nowISO(),amount:+amount||0,method,months:+months||1,from,to,comment:comment||''});
  if(!active)a.subStart=from;logAccess(a,'subscription',a.subEnd,to,'Продление');a.subEnd=to;savePf(p);return a},
 async setAccess(tid,mode,note){const p=pf();const a=p.accounts[tid];if(a.access===mode)return a;logAccess(a,'access',a.access,mode,note);a.access=mode;savePf(p);return a},
 async setBookingDisabled(tid,flag,note){const p=pf();const a=p.accounts[tid];logAccess(a,'online_booking',a.bookingDisabled?'OFF':'ON',flag?'OFF':'ON',note);a.bookingDisabled=!!flag;savePf(p);return a},
 async resetPassword(tid){const p=pf();const a=p.accounts[tid];const pw=QZ.tempPassword();a.pwHash=await QZ.hash(pw);a.mustChange=true;delete a.demoPassword;logAccess(a,'password','','temporary','Пароль сброшен');savePf(p);return pw},
 async leads(){return pf().leads},
 async addLead(f){const p=pf();p.leads.unshift({id:QZ.uid(),ts:nowISO(),status:'new',...f});savePf(p);return true},
 async setLead(id,status){const p=pf();const l=p.leads.find(x=>x.id===id);if(l)l.status=status;savePf(p)},
 demoAccounts(){return Object.values(pf().accounts).filter(a=>a.demoPassword).map(a=>({login:a.login,password:a.demoPassword,name:QZ.shopTitle(a,QZ.store.load(a.tenantId))}))},
};

/* ---- shop admin account API ---- */
QZ.account={
 async login(login,pw){const p=pf();const a=Object.values(p.accounts).find(x=>x.login===String(login).trim().toLowerCase());if(!a)throw new Error('bad_credentials');
  const h=await QZ.hash(pw);const ok=a.pwHash?(a.pwHash===h||a.pwHash==='plain:'+pw):(a.demoPassword===pw);if(!ok)throw new Error('bad_credentials');
  if(a.access==='BLOCKED')throw new Error('blocked');
  if(!a.firstLoginAt)a.firstLoginAt=nowISO();a.lastLoginAt=nowISO();savePf(p);L.set(SK,{tenantId:a.tenantId,ts:Date.now()});QZ.store.setCurrent(a.tenantId);return a},
 session(){const s=L.get(SK);if(!s)return null;const a=accOf(s.tenantId);if(!a){L.del(SK);return null}return a},
 logout(){L.del(SK)},
 current(){return this.session()},
 async changePassword(pw){const p=pf();const s=L.get(SK);const a=p.accounts[s.tenantId];a.pwHash=await QZ.hash(pw);a.mustChange=false;delete a.demoPassword;logAccess(a,'password','temporary','changed','Пароль изменён администратором');savePf(p);return a},
 async saveStep(tid,step){const p=pf();const a=p.accounts[tid];a.setupStep=Math.max(a.setupStep||0,step);savePf(p);return a},
 async completeSetup(t){const miss=QZ.profileChecks(t).filter(x=>!x.ok);if(miss.length)throw new Error('incomplete:'+miss.map(x=>x.l).join(', '));const p=pf();const a=p.accounts[t.id];a.profile='COMPLETED';a.setupStep=4;a.setupCompletedAt=a.setupCompletedAt||nowISO();savePf(p);return a},
 async publish(t){const p=pf();const a=p.accounts[t.id];const miss=QZ.publishChecks(t,a).filter(x=>!x.ok);if(miss.length)throw new Error('incomplete:'+miss.map(x=>x.l).join(', '));
  if(a.profile!=='COMPLETED'){a.profile='COMPLETED';a.setupCompletedAt=a.setupCompletedAt||nowISO()}a.pub='PUBLISHED';a.publishedAt=nowISO();savePf(p);return a},
 async unpublish(t){const p=pf();const a=p.accounts[t.id];a.pub='DRAFT';savePf(p);return a},
 async onlineStatus(t){return QZ.onlineStatus(t,accOf(t.id))},
};
})();
