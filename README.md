# Casino El Al3ab 🎮

## الحكم التلقائي في 0.4.0

من تطبيق Hub اضغط **العب بحكم تلقائي**. على CasaOS افتح `/play#auto` واستخدم رمز المذيع. كل الموجودين يقدروا يلعبوا، والسيرفر مسؤول عن التوقيت والتصحيح وإعلان الفائز.

شاشة العرض `/screen` تعرض السؤال كلمة كلمة والاختيارات واحدة واحدة. الجرس مفتوح 30 ثانية؛ عند الضغط يقف العرض والعداد، والفائز فقط يختار الحرف من موبايله خلال 8 ثواني. عند الخطأ أو عدم الإجابة يستكمل العرض من نفس مكانه. لا يظهر نص السؤال أو الاختيارات على الموبايلات في الوضع التلقائي.

البنك الجديد فيه **1008 أسئلة بأربع اختيارات** في 14 قسم و3 مستويات، مع الاحتفاظ ببنك المذيع اليدوي وملفاتك المستوردة. [طريقة اللعب والقواعد](AUTO_AR.md)

## 🎮 تشغيل اللعبة على CasaOS — من الصفر

على Mini PC بتاع CasaOS، افتح SSH ونفّذ الأوامر دي:

```bash
git clone https://github.com/aYmAn-Helmy/casino-elal3ab.git
cd casino-elal3ab
sudo bash install-casaos.sh
```

هيجهّز بنك الحكم التلقائي وبنك المذيع اليدوي، ولوحة المذيع، شاشة النتائج، وتطبيق الموبايل. السكربت بيطبع لك IP الجهاز وكلمة مرور المذيع العشوائية بعد التثبيت.

- `http://CASAOS_IP:3000/play` — اللاعب
- `http://CASAOS_IP:3000/admin` — المذيع
- `http://CASAOS_IP:3000/screen` — التلفزيون
- `http://CASAOS_IP:3000/download` — APK لو نزلت نسخة الإصدار على السيرفر

التثبيت الأول يحتاج إنترنت لبناء Docker وتنزيل APK من GitHub Releases؛ اللعب بعدها كله على LAN. التطبيق Android يتطلب إدخال IP:PORT للسيرفر أول مرة. **[الدليل الكامل للمبتدئين](CASAOS_START_HERE_AR.md)**.

## مكونات المشروع
- Node.js 24 + WebSocket (`ws`) للسيرفر والجرس
- SQLite لتخزين اللاعبين والنقاط
- واجهات ويب للاعب والمذيع وشاشة النتائج
- Docker وDocker Compose للتشغيل على CasaOS

## تشغيل سريع على Mini PC / CasaOS

```bash
git clone https://github.com/aYmAn-Helmy/casino-elal3ab.git
cd casino-elal3ab
cp .env.example .env
# غيّر ADMIN_PIN إلى سر قوي في ملف .env
sudo mkdir -p /DATA/AppData/casino-party-lan/{data,apk}
sudo chown -R 1000:1000 /DATA/AppData/casino-party-lan/data
docker compose up -d --build
```

بعد التشغيل: `http://SERVER_IP:3000` ثم `/play` للاعب و`/admin` للمذيع و`/screen` للشاشة.

لظهور التطبيق داخل **CasaOS**، ابنِ الصورة محليًا أولًا ثم استورد `docker-compose.casaos.yml` من Custom Install.

**اقرأ [دليل التثبيت بالعربي](README_AR.md) للمزيد**، و[توثيق البروتوكول](API.md).

## الأمان والتطوير
- لا ترفع ملف `.env` أو أي مفاتيح خاصة إلى GitHub.
- غيّر `ADMIN_PIN` النموذجي قبل التشغيل، ولا تعرض المنفذ 3000 على الإنترنت.
- طريقة احتساب السبق: أول ضغطة صحيحة **تصل للسيرفر** تفوز؛ ليست قياسًا مؤكدًا للحظة الضغط على الأجهزة.
- تثبيت متطلبات Docker أول مرة يتطلب الإنترنت، لكن اللعب على LAN لا يحتاج الإنترنت.

## الحالة
السيرفر متاح من تطبيق Android Hub أو من CasaOS.

## بنك المذيع اليدوي (1000 سؤال جاهز)
الريبو يحتوي على **1000 سؤال نصي للعب الجماعي** موزعة على 11 نوعًا (290 كلمات معكوسة، 230 عواصم، 200 كلمة في أغنية، 60 معلومات عامة، 50 وصف أكلة، 30 وصف مكان، 25 وصف مهنة، 50 أمثال شعبية، 25 أفلام ومسلسلات، 20 إفيهات أفلام، 20 غنّي لمطرب معين). الأسئلة ليست من لعبة مروان سري الرسمية؛ تشمل بعض الأمثال المتداولة وإشارات قصيرة لأعمال سينمائية. تُضاف الأسئلة تلقائيًا عند أول تشغيل فقط إذا كانت قاعدة الأسئلة فارغة، دون استبدال أي بنك أسئلة موجود. لاستبدالها بأسئلة لديك حق استخدامها، ادخل `/admin` وسجّل الدخول، ثم ارفع ملف JSON فيه من 1 إلى 1000 سؤال بالشكل الموجود في `questions/FORMAT.md`. المذيع فقط يرى الإجابة، بينما شاشة العرض تعرض السؤال والتصنيف. الأسئلة تتخزن في SQLite وتبقى بعد إعادة تشغيل الحاوية.

## v0.1.3 — قواعد اللعب والكروت وصوت جرس حقيقي

- الإجابة الصحيحة **+1**، والغلط **−1** ثم يتفتح الجرس **لكل اللاعبين** (حتى اللاعب الذي غلط).
- المذيع يقدر يدي كارت **أصفر −1** أو **أحمر −3** لأي لاعب؛ الكروت لا تطرد اللاعب، ويتسجل عددها جنب نقاطه.
- صوت الجرس عند الضغطة: تسجيل جرس استقبال حقيقي مرخّص CC BY 4.0 يحاول سكربت التثبيت تنزيله إلى `/DATA/AppData/casino-party-lan/data/bell.mp3`، وصوت معدني مُولّد كبديل لو التحميل ما نجحش. **مش نفس التسجيل الرسمي المؤكد من لعبة مروان سري** بدون عينة من الصوت الأصلي.
- نغمة النجاح تشتغل **فقط بعد ما المذيع يختار إجابة صح وتُضاف النقاط**. مفيش صوت قفل. باقي إعدادات CasaOS وتشغيل الموبايل زي ما هي.


## Previous release — Android Hub v0.2.0 (manual mode only)

The **separate Phone Hub APK** hosts the entire multiplayer game directly on an Android phone. **No CasaOS, PC, Docker or internet is required after the APK is installed.** Download `casino-elal3ab-hub.apk` from [GitHub Releases](https://github.com/aYmAn-Helmy/casino-elal3ab/releases/tag/v0.2.0).

1. Install **Hub** on one Android phone (Android 6+). Open the app and tap **Start server**.
2. Connect everyone to the host phone's manually enabled hotspot, or connect all phones to the same Wi-Fi. The host app does not switch on hotspot automatically.
3. The Hub app shows Wi-Fi/hotspot IP addresses, a **QR code** and a shareable `http://HOST_IP:3000/play` link.
4. Players scan QR or open the link in a browser. The existing `casino-elal3ab.apk` player APK can connect to the same IP.
5. The host taps **Open presenter dashboard** and uses the private host PIN displayed by the Hub app; `/screen` shows the public scoreboard on a TV.

The phone hosts **1000 bundled original text questions in 11 categories**, persistent SQLite scores/cards/usage, host-only answers, WebSocket first-buzz arbitration, +1 correct/−1 wrong and yellow/red cards. Audio stays on the player's phone. All HTML/CSS/JS pages reuse the CasaOS project source.

Android Hub uses a **user-started foreground service** with a persistent notification and partial wake lock. Device battery optimization, hotspot isolation, OEM restrictions and Wi-Fi policies can still affect availability when the screen is off; **do a real two-device test before your party**. Keep the host phone charging. Local unencrypted HTTP: never expose port 3000 to the Internet.

Both separate APKs are included in the v0.2.0 release. The prior CasaOS path remains available.
