"""Multilingual fragment grammars. Messages are composed from parts (opener x context x ask x
secondary x close x signature), then noised. Pre-sales intents exist in all 11 text languages;
the after-sales/order tail exists in en/fr/de (other markets write in English, which is realistic)."""
import numpy as np

# ------------------------------------------------------------------ customer side
C_GREET = {
    "en": ["Hello,", "Dear Sir or Madam,", "Good morning,", "Hi,", "Dear Chopard team,"],
    "fr": ["Bonjour,", "Madame, Monsieur,", "Bonsoir,", "Chère équipe Chopard,"],
    "de": ["Guten Tag,", "Sehr geehrte Damen und Herren,", "Hallo,", "Liebes Chopard-Team,"],
    "it": ["Buongiorno,", "Gentili signori,", "Salve,"], "es": ["Hola,", "Buenos días,", "Estimados señores:"],
    "ja": ["お世話になっております。", "はじめまして。", "こんにちは。"], "zh_CN": ["您好，", "你好，", "您好！"],
    "zh_TW": ["您好，", "你好，"], "ko": ["안녕하세요.", "안녕하세요, 쇼파드 팀."],
    "ar": ["مرحباً،", "السلام عليكم،", "تحية طيبة،"], "ru": ["Здравствуйте!", "Добрый день!", "Добрый вечер."],
}
C_CONTEXT = {
    "en": ["I saw this piece on your website.", "It would be a gift for my wife's birthday.", "I am planning a purchase for our anniversary.",
           "A friend recommended Chopard to me.", "I visited one of your boutiques last month.", ""],
    "fr": ["J'ai vu cette pièce sur votre site.", "Ce serait un cadeau pour l'anniversaire de ma femme.", "Je prépare un achat pour notre anniversaire de mariage.", ""],
    "de": ["Ich habe das Stück auf Ihrer Website gesehen.", "Es soll ein Geschenk zum Geburtstag meiner Frau werden.", "Wir planen einen Kauf zu unserem Hochzeitstag.", ""],
    "it": ["Ho visto questo pezzo sul vostro sito.", "Sarebbe un regalo per il compleanno di mia moglie.", ""],
    "es": ["He visto esta pieza en su web.", "Sería un regalo para el cumpleaños de mi esposa.", ""],
    "ja": ["ウェブサイトで拝見しました。", "妻の誕生日プレゼントを検討しています。", ""], "zh_CN": ["在官网上看到这款。", "想送给太太做生日礼物。", ""],
    "zh_TW": ["在官網上看到這款。", "想送給太太當生日禮物。", ""], "ko": ["홈페이지에서 보고 연락드립니다.", "아내 생일 선물로 생각하고 있습니다.", ""],
    "ar": ["رأيت هذه القطعة على موقعكم.", "أفكر في شرائها هدية لزوجتي.", ""], "ru": ["Увидела эту модель на вашем сайте.", "Хочу сделать подарок жене на день рождения.", ""],
}
REF_FMT = {"en": " (ref. {ref})", "fr": " (réf. {ref})", "de": " (Ref. {ref})", "it": " (rif. {ref})", "es": " (ref. {ref})",
           "ja": "（{ref}）", "zh_CN": "（型号{ref}）", "zh_TW": "（型號{ref}）", "ko": " ({ref})", "ar": " (المرجع {ref})", "ru": " (арт. {ref})"}
ASK = {
    "price": {
        "en": ["Could you please tell me the price of the {p}?", "What is the current retail price of the {p} in {cur}?", "How much is the {p}?"],
        "fr": ["Pourriez-vous m'indiquer le prix du modèle {p} ?", "Quel est le prix actuel du modèle {p} en {cur} ?"],
        "de": ["Könnten Sie mir bitte den Preis für das Modell {p} mitteilen?", "Was kostet das Modell {p} aktuell in {cur}?"],
        "it": ["Potreste indicarmi il prezzo del modello {p}?", "Qual è il prezzo attuale del modello {p} in {cur}?"],
        "es": ["¿Podrían indicarme el precio del modelo {p}?", "¿Cuál es el precio actual del modelo {p} en {cur}?"],
        "ja": ["{p}の価格を教えていただけますでしょうか。", "{p}の国内販売価格はおいくらでしょうか。"],
        "zh_CN": ["请问{p}的价格是多少？", "想了解一下{p}的售价，谢谢。"], "zh_TW": ["請問{p}的價格是多少？", "想了解{p}的售價，謝謝。"],
        "ko": ["{p} 가격이 어떻게 되나요?", "{p}의 판매 가격을 알려주실 수 있을까요?"],
        "ar": ["هل يمكنكم إخباري بسعر {p}؟", "كم سعر {p}؟"], "ru": ["Подскажите, пожалуйста, стоимость модели {p}.", "Сколько стоит {p}?"],
    },
    "availability": {
        "en": ["Is the {p} available in your {city} boutique? I would like to see it this week.", "Do you have the {p} in stock? If not, how long would I need to wait?"],
        "fr": ["Le modèle {p} est-il disponible dans votre boutique de {city} ?", "Avez-vous le modèle {p} en stock ? Sinon, quel est le délai ?"],
        "de": ["Ist das Modell {p} in Ihrer Boutique in {city} verfügbar?", "Haben Sie das Modell {p} vorrätig? Falls nicht, wie lange wäre die Wartezeit?"],
        "it": ["Il modello {p} è disponibile nella vostra boutique di {city}?", "Avete il modello {p} disponibile? Quali sono i tempi di attesa?"],
        "es": ["¿Está disponible el modelo {p} en su boutique de {city}?", "¿Tienen el modelo {p} en stock? Si no, ¿cuánto tendría que esperar?"],
        "ja": ["{p}は{city}のブティックに在庫はありますか。", "{p}の在庫状況を教えてください。"],
        "zh_CN": ["请问{p}在{city}的精品店有现货吗？", "{p}现在有货吗？如果没有，大概要等多久？"], "zh_TW": ["請問{p}在{city}的專賣店有現貨嗎？", "{p}目前有貨嗎？大概要等多久？"],
        "ko": ["{p} {city} 부티크에 재고가 있나요?", "{p} 재고가 있는지 궁금합니다. 없다면 얼마나 기다려야 하나요?"],
        "ar": ["هل {p} متوفر في البوتيك في {city}؟", "هل لديكم {p} في المخزون؟ وكم مدة الانتظار إذا لم يكن متوفراً؟"],
        "ru": ["Есть ли в наличии модель {p}? Хотела бы посмотреть её на этой неделе.", "Модель {p} есть в наличии? Если нет, сколько ждать?"],
    },
    "specs_watch": {
        "en": ["Could you tell me the case diameter, water resistance and power reserve of the {p}?", "What movement is used in the {p}, and is the bracelet interchangeable?"],
        "fr": ["Pourriez-vous m'indiquer le diamètre du boîtier, l'étanchéité et la réserve de marche du modèle {p} ?", "Quel mouvement équipe le modèle {p} ? Le bracelet est-il interchangeable ?"],
        "de": ["Können Sie mir Gehäusedurchmesser, Wasserdichtigkeit und Gangreserve des Modells {p} nennen?", "Welches Uhrwerk ist im Modell {p} verbaut, und ist das Armband austauschbar?"],
        "it": ["Potreste indicarmi diametro della cassa, impermeabilità e riserva di carica del modello {p}?"],
        "es": ["¿Podrían indicarme el diámetro de la caja, la hermeticidad y la reserva de marcha del modelo {p}?"],
        "ja": ["{p}のケース径、防水性能、パワーリザーブを教えてください。"], "zh_CN": ["请问{p}的表壳直径、防水深度和动力储存是多少？"],
        "zh_TW": ["請問{p}的錶殼直徑、防水深度和動力儲存是多少？"], "ko": ["{p}의 케이스 지름, 방수 성능, 파워리저브를 알려주세요."],
        "ar": ["هل يمكنكم تزويدي بقطر العلبة ومقاومة الماء واحتياطي الطاقة لـ {p}؟"], "ru": ["Подскажите диаметр корпуса, водонепроницаемость и запас хода модели {p}."],
    },
    "specs_jewellery": {
        "en": ["What is the carat weight of the diamonds on the {p}, and which sizes are available?"],
        "fr": ["Quel est le poids en carats des diamants du modèle {p}, et quelles tailles sont disponibles ?"],
        "de": ["Wie hoch ist das Karatgewicht der Diamanten beim Modell {p}, und welche Größen gibt es?"],
        "it": ["Qual è il peso in carati dei diamanti del modello {p} e quali misure sono disponibili?"],
        "es": ["¿Cuál es el peso en quilates de los diamantes del modelo {p} y qué tallas hay?"],
        "ja": ["{p}のダイヤモンドのカラット数と、ご用意のあるサイズを教えてください。"], "zh_CN": ["请问{p}的钻石克拉数是多少？有哪些尺寸？"],
        "zh_TW": ["請問{p}的鑽石克拉數是多少？有哪些尺寸？"], "ko": ["{p}의 다이아몬드 캐럿과 사이즈를 알려주세요."],
        "ar": ["ما هو وزن الألماس بالقيراط في {p}، وما المقاسات المتوفرة؟"], "ru": ["Какой вес бриллиантов у модели {p} и какие размеры доступны?"],
    },
    "photos": {
        "en": ["Could you send me some additional photos of the {p}, ideally worn?", "Do you have a video or real-life pictures of the {p}? The website photos are not enough for me to decide."],
        "fr": ["Pourriez-vous m'envoyer des photos supplémentaires du modèle {p}, si possible portées ?", "Auriez-vous une vidéo du modèle {p} ?"],
        "de": ["Könnten Sie mir weitere Fotos des Modells {p} schicken, gerne getragen?", "Gibt es ein Video vom Modell {p}?"],
        "it": ["Potreste inviarmi altre foto del modello {p}, magari indossato?"], "es": ["¿Podrían enviarme más fotos del modelo {p}, a ser posible puesto?"],
        "ja": ["{p}の着用画像や動画があれば送っていただけますか。"], "zh_CN": ["可以发一些{p}的实拍图或上手视频吗？"], "zh_TW": ["可以傳一些{p}的實拍照或上手影片嗎？"],
        "ko": ["{p} 착용 사진이나 영상을 보내주실 수 있나요?"], "ar": ["هل يمكنكم إرسال صور إضافية لـ {p} وهي ملبوسة؟"], "ru": ["Пришлите, пожалуйста, живые фото или видео модели {p}."],
    },
    "customization": {
        "en": ["Is it possible to engrave a short message on the {p}?", "Could the {p} be resized before {when}, and what would it cost?", "Can the {p} be ordered with a different strap or stone?"],
        "fr": ["Est-il possible de faire graver un message sur le modèle {p} ?", "Le modèle {p} peut-il être mis à ma taille avant {when} ?"],
        "de": ["Ist eine Gravur auf dem Modell {p} möglich?", "Kann das Modell {p} bis {when} angepasst werden?"],
        "it": ["È possibile incidere un messaggio sul modello {p}?"], "es": ["¿Es posible grabar un mensaje en el modelo {p}?"],
        "ja": ["{p}に刻印はできますか。"], "zh_CN": ["{p}可以刻字吗？"], "zh_TW": ["{p}可以刻字嗎？"], "ko": ["{p}에 각인이 가능한가요?"],
        "ar": ["هل يمكن نقش رسالة على {p}؟"], "ru": ["Можно ли сделать гравировку на модели {p}?"],
    },
    "repair": {"en": ["My {p} has stopped working / is losing time. How can I have it serviced and how much would it cost?", "The crystal of my {p} has some condensation inside. What should I do?"],
               "fr": ["Ma montre {p} retarde depuis quelques semaines. Comment la faire réviser et à quel prix ?"], "de": ["Meine {p} geht seit einigen Wochen nach. Wie kann ich sie zum Service bringen?"]},
    "warranty": {"en": ["Is my {p} still under warranty? I bought it {bought}.", "I have lost the warranty card of my {p}. Can I get a replacement?"],
                 "fr": ["Ma {p} est-elle encore sous garantie ? Je l'ai achetée {bought}."], "de": ["Ist meine {p} noch in der Garantie? Gekauft {bought}."]},
    "order_status": {"en": ["I placed order {order} on {odate} and have not received a shipping notification yet.", "Where is my order {order}? The tracking has not moved for three days."],
                     "fr": ["J'ai passé la commande {order} le {odate} et je n'ai toujours pas de confirmation d'envoi."], "de": ["Ich habe am {odate} die Bestellung {order} aufgegeben und noch keine Versandbestätigung erhalten."]},
    "returns": {"en": ["I would like to return order {order}. It was a gift and does not fit. How do I get a return number?"],
                "fr": ["Je souhaite retourner la commande {order}. Comment obtenir un numéro de retour ?"], "de": ["Ich möchte die Bestellung {order} zurücksenden. Wie erhalte ich eine Rücksendenummer?"]},
    "authenticity": {"en": ["I inherited a {p} without papers. Can you confirm it is authentic?", "I am buying a second-hand {p}. Can you verify the serial number?"],
                     "fr": ["J'ai hérité d'une {p} sans papiers. Pouvez-vous confirmer son authenticité ?"], "de": ["Ich habe eine {p} ohne Papiere geerbt. Können Sie die Echtheit prüfen?"]},
    "care": {"en": ["The diamonds in my {p} no longer move freely after a fall. Is this covered?", "Can I wear my {p} in the sea?"],
             "fr": ["Les diamants de ma {p} ne bougent plus après une chute. Est-ce couvert ?"], "de": ["Darf ich meine {p} beim Schwimmen tragen?"]},
    "boutique": {"en": ["I would like to book an appointment at the {city} boutique for a private viewing.", "What are the opening hours of your {city} boutique?"],
                 "fr": ["Je souhaiterais prendre rendez-vous à la boutique de {city}."], "de": ["Ich möchte einen Termin in der Boutique in {city} vereinbaren."]},
    "complaint": {"en": ["My watch has been at the service centre for over two months and nobody updates me. This is unacceptable for a brand like Chopard.", "I am very disappointed with the repair of my {p}."],
                  "fr": ["Ma montre est au service après-vente depuis plus de deux mois sans nouvelles. C'est inacceptable."], "de": ["Meine Uhr ist seit über zwei Monaten im Service und niemand meldet sich. Das ist inakzeptabel."]},
    "privacy_press_safety": {"en": ["Please delete all personal data you hold about me (GDPR request).", "I am a journalist preparing an article on sustainable luxury. Who can I contact?", "I developed a skin reaction after wearing my bracelet."],
                             "fr": ["Merci de supprimer toutes mes données personnelles (demande RGPD)."], "de": ["Bitte löschen Sie alle meine personenbezogenen Daten (DSGVO-Anfrage)."]},
}
SECONDARY = {
    "en": "Also, {s}", "fr": "Par ailleurs, {s}", "de": "Außerdem: {s}", "it": "Inoltre, {s}", "es": "Además, {s}",
    "ja": "また、{s}", "zh_CN": "另外，{s}", "zh_TW": "另外，{s}", "ko": "그리고 {s}", "ar": "وأيضاً، {s}", "ru": "Также {s}",
}
C_CLOSE = {
    "en": ["Thank you in advance.", "Many thanks,", "Kind regards,", "Best regards,", "Looking forward to your reply."],
    "fr": ["Merci d'avance.", "Cordialement,", "Bien à vous,"], "de": ["Vielen Dank im Voraus.", "Mit freundlichen Grüßen", "Beste Grüße"],
    "it": ["Grazie in anticipo.", "Cordiali saluti,"], "es": ["Gracias de antemano.", "Un saludo,"], "ja": ["よろしくお願いいたします。"],
    "zh_CN": ["谢谢！", "期待您的回复。"], "zh_TW": ["謝謝！", "期待您的回覆。"], "ko": ["감사합니다."], "ar": ["شكراً لكم.", "مع خالص التحية،"], "ru": ["Заранее спасибо.", "С уважением,"],
}
SUBJECT = {
    "price": {"en": ["Price request", "Price of {f}", "{f} price"], "fr": ["Demande de prix", "Prix {f}"], "de": ["Preisanfrage {f}"], "it": ["Richiesta prezzo"], "es": ["Consulta de precio"],
              "ja": ["価格について"], "zh_CN": ["价格咨询"], "zh_TW": ["價格查詢"], "ko": ["가격 문의"], "ar": ["استفسار عن السعر"], "ru": ["Вопрос о цене"]},
    "availability": {"en": ["Availability {f}", "Is it in stock?"], "fr": ["Disponibilité {f}"], "de": ["Verfügbarkeit {f}"], "it": ["Disponibilità"], "es": ["Disponibilidad"],
                     "ja": ["在庫確認"], "zh_CN": ["是否有货"], "zh_TW": ["是否有貨"], "ko": ["재고 문의"], "ar": ["التوفر"], "ru": ["Наличие"]},
    "specs": {"en": ["Question about {f}", "Technical details"], "fr": ["Question sur {f}"], "de": ["Frage zu {f}"], "it": ["Domanda tecnica"], "es": ["Pregunta técnica"],
              "ja": ["仕様について"], "zh_CN": ["参数咨询"], "zh_TW": ["規格詢問"], "ko": ["사양 문의"], "ar": ["مواصفات"], "ru": ["Характеристики"]},
    "photos": {"en": ["More photos please", "Photos {f}"], "fr": ["Photos {f}"], "de": ["Fotos {f}"], "it": ["Foto"], "es": ["Fotos"],
               "ja": ["写真のお願い"], "zh_CN": ["实拍图"], "zh_TW": ["實拍照"], "ko": ["사진 요청"], "ar": ["صور"], "ru": ["Фото"]},
    "customization": {"en": ["Engraving request", "Resizing"], "fr": ["Gravure"], "de": ["Gravur"], "it": ["Incisione"], "es": ["Grabado"],
                      "ja": ["刻印について"], "zh_CN": ["刻字"], "zh_TW": ["刻字"], "ko": ["각인 문의"], "ar": ["نقش"], "ru": ["Гравировка"]},
    "repair": {"en": ["Watch service", "Repair request"], "fr": ["Réparation"], "de": ["Reparatur"]}, "warranty": {"en": ["Warranty question"], "fr": ["Garantie"], "de": ["Garantie"]},
    "order_status": {"en": ["Order {order}", "Where is my order?"], "fr": ["Commande {order}"], "de": ["Bestellung {order}"]},
    "returns": {"en": ["Return request"], "fr": ["Retour"], "de": ["Rücksendung"]}, "authenticity": {"en": ["Authenticity check"], "fr": ["Authenticité"], "de": ["Echtheit"]},
    "care": {"en": ["Care question"], "fr": ["Entretien"], "de": ["Pflege"]}, "boutique": {"en": ["Appointment"], "fr": ["Rendez-vous"], "de": ["Termin"]},
    "complaint": {"en": ["Complaint", "Very disappointed"], "fr": ["Réclamation"], "de": ["Beschwerde"]},
    "privacy_press_safety": {"en": ["Data request", "Press enquiry"], "fr": ["Demande RGPD"], "de": ["Datenanfrage"]},
}
WEBFORM_TOPICS = {"price": "Product information", "availability": "Product information", "specs": "Product information", "photos": "Product information",
                  "customization": "Product information", "repair": "After Sales Service", "warranty": "After Sales Service", "authenticity": "After Sales Service",
                  "care": "After Sales Service", "order_status": "Question related to an online order", "returns": "Return of online order",
                  "boutique": "Boutique appointment", "complaint": "Others", "privacy_press_safety": "Privacy"}
WEBFORM_ALL_TOPICS = sorted(set(WEBFORM_TOPICS.values()) | {"Press and PR", "Product safety"})

# ------------------------------------------------------------------ agent side
A_GREET = {"en": "Dear {name},", "fr": "Chère Madame, cher Monsieur {last},", "de": "Sehr geehrte/r {name},", "it": "Gentile {name},", "es": "Estimado/a {name}:",
           "ja": "{last}様", "zh_CN": "尊敬的{last}先生/女士：", "zh_TW": "親愛的{last}先生/小姐：", "ko": "{last} 고객님께,", "ar": "عزيزي/عزيزتي {name}،", "ru": "Уважаемый(ая) {name},"}
A_THANKS = {"en": "Thank you for contacting Chopard.", "fr": "Nous vous remercions d'avoir contacté Chopard.", "de": "Vielen Dank für Ihre Nachricht an Chopard.",
            "it": "La ringraziamo per aver contattato Chopard.", "es": "Gracias por contactar con Chopard.", "ja": "この度はショパールにお問い合わせいただき、誠にありがとうございます。",
            "zh_CN": "感谢您联系萧邦。", "zh_TW": "感謝您聯繫蕭邦。", "ko": "쇼파드에 문의해 주셔서 감사합니다.", "ar": "شكراً لتواصلكم مع شوبارد.", "ru": "Благодарим вас за обращение в Chopard."}
A_ANSWER = {
    "price": {"en": "The {p} is currently priced at {price}.", "fr": "Le modèle {p} est actuellement proposé au prix de {price}.", "de": "Das Modell {p} kostet derzeit {price}.",
              "it": "Il modello {p} ha un prezzo attuale di {price}.", "es": "El modelo {p} tiene un precio actual de {price}.", "ja": "{p}の現在の価格は{price}でございます。",
              "zh_CN": "{p}目前的售价为{price}。", "zh_TW": "{p}目前售價為{price}。", "ko": "{p}의 현재 가격은 {price}입니다.", "ar": "سعر {p} حالياً هو {price}.", "ru": "Стоимость модели {p} составляет {price}."},
    "availability_yes": {"en": "Good news: the {p} is available at our {b} boutique. We would be delighted to welcome you.", "fr": "Bonne nouvelle : le modèle {p} est disponible dans notre boutique {b}.",
                         "de": "Gute Nachricht: Das Modell {p} ist in unserer Boutique {b} verfügbar.", "it": "Il modello {p} è disponibile presso la nostra boutique {b}.",
                         "es": "El modelo {p} está disponible en nuestra boutique {b}.", "ja": "{p}は{b}ブティックにご用意がございます。", "zh_CN": "{p}目前在{b}精品店有现货。",
                         "zh_TW": "{p}目前在{b}專賣店有現貨。", "ko": "{p}은(는) {b} 부티크에 재고가 있습니다.", "ar": "يسعدنا إبلاغكم بأن {p} متوفر في بوتيك {b}.", "ru": "Модель {p} есть в наличии в бутике {b}."},
    "availability_no": {"en": "The {p} is not currently in stock nearby; we can arrange a transfer within approximately {lead} days.", "fr": "Le modèle {p} n'est pas en stock actuellement ; un transfert est possible sous environ {lead} jours.",
                        "de": "Das Modell {p} ist derzeit nicht vorrätig; ein Transfer ist in etwa {lead} Tagen möglich.", "it": "Il modello {p} non è al momento disponibile; possiamo organizzare un trasferimento in circa {lead} giorni.",
                        "es": "El modelo {p} no está en stock; podemos organizar un traslado en unos {lead} días.", "ja": "{p}は現在在庫がございませんが、約{lead}日でお取り寄せが可能です。",
                        "zh_CN": "{p}目前暂无现货，约{lead}天可调货。", "zh_TW": "{p}目前暫無現貨，約{lead}天可調貨。", "ko": "{p}은(는) 현재 재고가 없으며 약 {lead}일 내 이동 가능합니다.",
                        "ar": "{p} غير متوفر حالياً، ويمكننا ترتيب نقله خلال {lead} أيام تقريباً.", "ru": "Модели {p} сейчас нет в наличии; доставка в бутик возможна примерно за {lead} дней."},
    "specs": {"en": "The {p} has a {size} mm case, water resistance to {wr} m and a {pr}-hour power reserve ({mvt}).", "fr": "Le modèle {p} dispose d'un boîtier de {size} mm, étanche à {wr} m, avec une réserve de marche de {pr} heures ({mvt}).",
              "de": "Das Modell {p} hat ein {size}-mm-Gehäuse, ist bis {wr} m wasserdicht und bietet {pr} Stunden Gangreserve ({mvt}).", "it": "Il modello {p} ha una cassa di {size} mm, impermeabile fino a {wr} m, riserva di carica di {pr} ore ({mvt}).",
              "es": "El modelo {p} tiene una caja de {size} mm, hermética hasta {wr} m y {pr} horas de reserva de marcha ({mvt}).", "ja": "{p}はケース径{size}mm、{wr}m防水、パワーリザーブ約{pr}時間（{mvt}）でございます。",
              "zh_CN": "{p}表壳直径{size}毫米，防水{wr}米，动力储存{pr}小时（{mvt}）。", "zh_TW": "{p}錶殼直徑{size}毫米，防水{wr}米，動力儲存{pr}小時（{mvt}）。",
              "ko": "{p}은(는) {size}mm 케이스, {wr}m 방수, {pr}시간 파워리저브({mvt})를 갖추고 있습니다.", "ar": "يتميز {p} بعلبة قطرها {size} مم ومقاومة للماء حتى {wr} م واحتياطي طاقة {pr} ساعة ({mvt}).",
              "ru": "Модель {p}: корпус {size} мм, водонепроницаемость {wr} м, запас хода {pr} ч ({mvt})."},
    "specs_jewellery": {"en": "The {p} is crafted in {mat} and is available in several sizes; our boutique team can confirm the exact carat weight for your size.", "fr": "Le modèle {p} est réalisé en {mat} et existe en plusieurs tailles.",
                        "de": "Das Modell {p} ist aus {mat} gefertigt und in mehreren Größen erhältlich."},
    "photos": {"en": "Please find attached additional photos and a short video of the {p}.", "fr": "Vous trouverez ci-joint des photos supplémentaires et une courte vidéo du modèle {p}.",
               "de": "Anbei finden Sie weitere Fotos und ein kurzes Video des Modells {p}.", "it": "In allegato trova altre foto e un breve video del modello {p}.", "es": "Adjuntamos fotos adicionales y un breve vídeo del modelo {p}.",
               "ja": "{p}の追加画像と動画をお送りいたします。", "zh_CN": "附上{p}的更多图片和短视频。", "zh_TW": "附上{p}的更多照片與短片。", "ko": "{p}의 추가 사진과 영상을 첨부해 드립니다.",
               "ar": "تجدون مرفقاً صوراً إضافية وفيديو قصيراً لـ {p}.", "ru": "Во вложении дополнительные фото и короткое видео модели {p}."},
    "customization": {"en": "Engraving and adjustments are possible on the {p}; our workshop estimates around {lead} days. A quote will follow.", "fr": "Une gravure ou un ajustement est possible sur le modèle {p} ; notre atelier estime un délai d'environ {lead} jours.",
                      "de": "Gravur und Anpassung sind beim Modell {p} möglich; unser Atelier rechnet mit etwa {lead} Tagen."},
    "repair": {"en": "Please bring your watch to your nearest Chopard boutique or send it to us with the Service Request Form; our watchmakers will provide a quote after inspection.",
               "fr": "Nous vous invitons à déposer votre montre en boutique ou à nous l'envoyer avec le formulaire de demande de service ; un devis vous sera transmis après examen.",
               "de": "Bitte bringen Sie Ihre Uhr in eine Chopard Boutique oder senden Sie sie mit dem Serviceformular ein; nach der Prüfung erhalten Sie einen Kostenvoranschlag."},
    "warranty": {"en": "Chopard's international warranty covers manufacturing defects for 24 months from purchase, extendable to 5 years with online registration.",
                 "fr": "La garantie internationale Chopard couvre les défauts de fabrication pendant 24 mois, extensible à 5 ans après enregistrement en ligne.",
                 "de": "Die internationale Chopard-Garantie deckt Herstellungsfehler 24 Monate ab Kauf ab und kann online auf 5 Jahre verlängert werden."},
    "order_status": {"en": "Your order {order} has been shipped and should arrive within one business day; an adult signature is required on delivery.",
                     "fr": "Votre commande {order} a été expédiée et devrait arriver sous un jour ouvré.", "de": "Ihre Bestellung {order} wurde versandt und sollte innerhalb eines Werktags eintreffen."},
    "returns": {"en": "You may return online purchases within 30 days of delivery in their original condition with all certificates. Your return number (RMA) is {rma}.",
                "fr": "Les achats en ligne peuvent être retournés sous 30 jours dans leur état d'origine. Votre numéro de retour est {rma}.", "de": "Online-Käufe können innerhalb von 30 Tagen zurückgesendet werden. Ihre Rücksendenummer lautet {rma}."},
    "authenticity": {"en": "A Certificate of Authenticity can be issued after examination by our Geneva workshop via an authorised retailer; a fee applies.",
                     "fr": "Un certificat d'authenticité peut être établi après examen par notre atelier de Genève ; des frais s'appliquent.", "de": "Nach Prüfung in unserem Genfer Atelier kann ein Echtheitszertifikat ausgestellt werden; es fallen Gebühren an."},
    "care": {"en": "Free-moving diamonds that stop moving after a fall are not considered a manufacturing defect, but our service centre can check the piece.",
             "fr": "Des diamants mobiles qui ne bougent plus après une chute ne constituent pas un défaut de fabrication ; notre service peut toutefois vérifier la pièce.", "de": "Nach einem Sturz nicht mehr bewegliche Diamanten gelten nicht als Herstellungsfehler; unser Service prüft die Uhr gerne."},
    "boutique": {"en": "We would be pleased to welcome you at our {b} boutique; your appointment is confirmed.", "fr": "Nous serons ravis de vous accueillir dans notre boutique {b} ; votre rendez-vous est confirmé.",
                 "de": "Wir freuen uns, Sie in unserer Boutique {b} zu begrüßen; Ihr Termin ist bestätigt."},
    "complaint": {"en": "Please accept our sincere apologies. I have escalated your case to our after-sales manager, who will contact you personally.",
                  "fr": "Veuillez accepter nos sincères excuses. Votre dossier a été transmis à notre responsable après-vente.", "de": "Bitte entschuldigen Sie. Ich habe Ihren Fall an unsere Service-Leitung weitergeleitet."},
    "privacy_press_safety": {"en": "Your request has been forwarded to the relevant team, who will respond within the legal time frame.",
                             "fr": "Votre demande a été transmise à l'équipe concernée.", "de": "Ihre Anfrage wurde an das zuständige Team weitergeleitet."},
}
A_CLARIFY = {"en": "To assist you, could you please share the reference number (or a photo) of the piece{extra}?", "fr": "Afin de vous aider, pourriez-vous nous indiquer la référence (ou une photo) de la pièce{extra} ?",
             "de": "Damit wir Ihnen helfen können, teilen Sie uns bitte die Referenznummer (oder ein Foto) mit{extra}.", "it": "Per aiutarla, potrebbe indicarci il numero di referenza (o una foto){extra}?",
             "es": "Para ayudarle, ¿podría indicarnos la referencia (o una foto){extra}?", "ja": "お調べするため、製品のリファレンス番号（またはお写真）をお知らせいただけますでしょうか{extra}。",
             "zh_CN": "为了更好地协助您，请提供产品型号（或照片）{extra}。", "zh_TW": "為了協助您，請提供產品型號（或照片）{extra}。", "ko": "도움을 드리기 위해 제품 레퍼런스 번호(또는 사진)를 알려주시겠어요{extra}?",
             "ar": "لمساعدتكم، هل يمكنكم تزويدنا برقم المرجع (أو صورة) للقطعة{extra}؟", "ru": "Чтобы помочь вам, пришлите, пожалуйста, артикул (или фото) изделия{extra}."}
A_CHECKING = {"en": "I am checking this with our {team} and will come back to you shortly.", "fr": "Je vérifie auprès de notre {team} et reviens vers vous rapidement.",
              "de": "Ich kläre dies mit unserem {team} und melde mich in Kürze.", "it": "Sto verificando con il nostro {team} e la ricontatterò a breve.", "es": "Lo estoy consultando con nuestro {team} y le responderé en breve.",
              "ja": "{team}に確認のうえ、改めてご連絡いたします。", "zh_CN": "我们正在与{team}确认，稍后回复您。", "zh_TW": "我們正與{team}確認，稍後回覆您。", "ko": "{team}에 확인 후 곧 다시 연락드리겠습니다.",
              "ar": "نتحقق من ذلك مع {team} وسنعود إليكم قريباً.", "ru": "Я уточняю этот вопрос у {team} и скоро вернусь к вам."}
A_CLOSE = {"en": "Please do not hesitate to contact us should you need any further assistance.\n\nKind regards,\nChopard Client Care", "fr": "Nous restons à votre disposition.\n\nBien cordialement,\nService Clients Chopard",
           "de": "Für weitere Fragen stehen wir Ihnen gerne zur Verfügung.\n\nMit freundlichen Grüßen\nChopard Kundenservice", "it": "Restiamo a sua disposizione.\n\nCordiali saluti,\nChopard Client Care",
           "es": "Quedamos a su disposición.\n\nUn cordial saludo,\nChopard Client Care", "ja": "ご不明な点がございましたら、お気軽にお問い合わせください。\n\nショパール カスタマーケア", "zh_CN": "如有任何问题，欢迎随时联系我们。\n\n萧邦客户服务",
           "zh_TW": "如有任何問題，歡迎隨時與我們聯繫。\n\n蕭邦客戶服務", "ko": "추가 문의 사항이 있으시면 언제든지 연락 주십시오.\n\n쇼파드 고객 서비스", "ar": "لا تترددوا في التواصل معنا لأي استفسار.\n\nخدمة عملاء شوبارد",
           "ru": "Будем рады помочь вам и в дальнейшем.\n\nС уважением,\nChopard Client Care"}
TEAM_NAME = {"availability": "boutique team", "customization": "workshop", "repair": "after-sales service", "warranty": "after-sales service", "authenticity": "Geneva workshop",
             "returns": "e-commerce logistics team", "complaint": "after-sales manager", "order_status": "logistics team", "privacy_press_safety": "legal team", "photos": "image library team"}
CUST_THANKS = {"en": ["Thank you very much!", "Perfect, thanks.", "Great, I will visit the boutique."], "fr": ["Merci beaucoup !", "Parfait, merci."], "de": ["Vielen Dank!", "Super, danke."],
               "it": ["Grazie mille!"], "es": ["¡Muchas gracias!"], "ja": ["ありがとうございました。"], "zh_CN": ["好的，谢谢！"], "zh_TW": ["好的，謝謝！"], "ko": ["감사합니다!"], "ar": ["شكراً جزيلاً!"], "ru": ["Спасибо большое!"]}
CUST_GIVE_REF = {"en": "It is the {ref}.", "fr": "Il s'agit de la référence {ref}.", "de": "Es handelt sich um {ref}.", "it": "Si tratta del {ref}.", "es": "Es la referencia {ref}.",
                 "ja": "{ref}です。", "zh_CN": "型号是{ref}。", "zh_TW": "型號是{ref}。", "ko": "{ref}입니다.", "ar": "المرجع هو {ref}.", "ru": "Артикул {ref}."}

# ------------------------------------------------------------------ boutique notes, internal comments, spam, cruft
BOUTIQUE_NOTE = {
    "en": "Client visited the boutique on {vdate}. Interested in {p}. {ask_short} Follow up by {follow}.",
    "fr": "Cliente venue en boutique le {vdate}. Intéressée par {p}. {ask_short} Relance par {follow}.",
    "de": "Kundin am {vdate} in der Boutique. Interesse an {p}. {ask_short} Nachfassen per {follow}.",
    "it": "Cliente in boutique il {vdate}. Interessata a {p}. {ask_short} Ricontattare via {follow}.",
    "ja": "{vdate}ご来店。{p}にご興味。{ask_short} {follow}にてフォロー。", "zh_CN": "客人于{vdate}到店，对{p}感兴趣。{ask_short} 通过{follow}跟进。",
}
ASK_SHORT = {"price": "Asked for price.", "availability": "Wants it this week, not in stock.", "specs": "Questions on size and materials.", "photos": "Wants photos sent.",
             "customization": "Asked about engraving/resizing.", "repair": "Brought watch for service quote.", "warranty": "Warranty question.", "authenticity": "Wants authenticity check.",
             "care": "Care question.", "boutique": "Wants private viewing.", "complaint": "Unhappy with repair delay.", "order_status": "Online order question.", "returns": "Wants to return online purchase.",
             "privacy_press_safety": "Data request."}
COMMENT = {
    "en": ["Checked stock with {b}.", "Sent to {team} for quote.", "Customer called back, no answer.", "Price confirmed from price list {ver}.", "Waiting for reply from {team}.", "Reassigned: wrong market.",
           "Template {tpl} used.", "Duplicate of an earlier case from the same client.", "Asked client for serial number."],
    "fr": ["Stock vérifié avec {b}.", "Envoyé au {team} pour devis.", "Relance cliente sans réponse.", "Prix confirmé (liste {ver}).", "En attente de retour du {team}.", "Réaffecté : mauvais marché.", "Modèle {tpl} utilisé."],
}
SPAM = [
    ("Продвижение сайта в ТОП-10 Яндекс", "Здравствуйте! Предлагаем продвижение вашего сайта в ТОП-10 за {n} дней. Гарантия результата. Звоните!"),
    ("Оптовые поставки часов", "Уважаемые партнёры! Предлагаем оптовые поставки реплик швейцарских часов. Скидка {n}% до конца месяца."),
    ("Kostenlose Werbung für Ihr Unternehmen", "Sehr geehrte Damen und Herren, wir bieten Ihnen {n} Backlinks und Top-Rankings bei Google. Jetzt kostenlos testen!"),
    ("Ihre Rechnung Nr. {n}", "Anbei erhalten Sie Ihre offene Rechnung Nr. {n}. Bitte begleichen Sie den Betrag innerhalb von 3 Tagen. Download: rechnung-{n}.zip"),
    ("Newsletter: Neue Kollektion", "Entdecken Sie unsere neue Kollektion! Bis zu {n}% Rabatt. Abmelden: hier klicken."),
    ("Partnership opportunity", "Hi, I'm reaching out on behalf of a leading influencer agency with {n}M followers. Let's discuss a collaboration."),
    ("Investment opportunity: {n}% returns", "Dear friend, invest in our crypto fund and earn {n}% monthly. Limited spots."),
    ("SEO audit for chopard.com", "We found {n} critical SEO issues on your website. Reply to get the free report."),
    ("Out of Office", "I am currently out of the office with limited access to email and will return on Monday."),
    ("Re: Your parcel is waiting", "Your parcel could not be delivered. Pay the {n} EUR customs fee here to reschedule."),
    ("Ваш выигрыш", "Поздравляем! Вы выиграли {n} 000 рублей. Для получения перейдите по ссылке."),
    ("Lieferantenanfrage", "Wir sind Hersteller von Verpackungen und Displays. Mindestbestellmenge {n} Stück."),
]
SIGNATURE_CRUFT = {"en": ["Sent from my iPhone", "Get Outlook for iOS", "Sent from my Galaxy"], "fr": ["Envoyé de mon iPhone"], "de": ["Von meinem iPhone gesendet"],
                   "it": ["Inviato da iPhone"], "es": ["Enviado desde mi iPhone"], "ja": ["iPhoneから送信"]}
DISCLAIMER = "This e-mail and any attachments are confidential and intended solely for the addressee. If you have received it in error, please delete it."
QUOTE_HDR = {"en": "On {d}, Chopard Client Care wrote:", "fr": "Le {d}, Service Clients Chopard a écrit :", "de": "Am {d} schrieb Chopard Kundenservice:"}
EMOJI = ["🙏", "😊", "💎", "👍", "❤️", "✨", "🥰"]
FULLWIDTH = str.maketrans("0123456789-", "０１２３４５６７８９－")

# ------------------------------------------------------------------ workshop intake (staff side)
# Repair intake notes a boutique writes when it takes a piece in for the workshop [Profile: SR- records].
# {p} = product family, {work} = requested work, {wear} = condition noted at intake.
WS_WORK = {
    "en": ["Client would like battery changed.", "Please estimate to place back into working order.", "Full service requested.", "Watch stops, please check movement.",
           "Strap replacement, client chose a new strap.", "Bracelet to be resized.", "Stone loose, please check and estimate.", "Polishing and water-resistance test."],
    "fr": ["Changement de pile svp.", "Remise en état de fonctionnement.", "Révision complète demandée.", "La montre s'arrête, contrôler le mouvement.",
           "Remplacement du bracelet.", "Mise à taille du bracelet.", "Pierre qui bouge, devis svp.", "Polissage et contrôle d'étanchéité."],
    "de": ["Batteriewechsel bitte.", "Bitte Kostenvoranschlag für Reparatur.", "Komplette Revision gewünscht.", "Uhr bleibt stehen, Werk prüfen.",
           "Armband ersetzen.", "Armband kürzen.", "Stein lose, bitte prüfen.", "Polieren und Wasserdichtigkeit prüfen."],
    "it": ["Cambio batteria.", "Preventivo per riparazione.", "Revisione completa richiesta.", "L'orologio si ferma, controllare il movimento."],
    "ja": ["電池交換をお願いします。", "修理見積をお願いします。", "オーバーホール希望。", "止まるため、ムーブメント点検お願いします。", "石動きのため、お預かり。修理見積いたします。"],
    "zh_CN": ["腕表停止走时，需要维修检测。", "客人要求更换电池。", "腕表需要检测保养。", "走时不准，需要维修保养检测。", "表带更换。"],
    "zh_TW": ["腕錶停止走時，需要維修檢測。", "客人要求更換電池。", "腕錶需要檢測保養。"],
    "ar": ["تغيير البطارية من فضلكم.", "الساعة تتوقف، يرجى الفحص وتقديم عرض سعر."],
}
WS_WEAR = {
    "en": ["Normal signs of wear, scratches on case and bracelet.", "Light scratches on the bezel.", "No visible damage.", "Strap worn."],
    "fr": ["Traces d'usage normales, rayures sur la boîte.", "Légères rayures sur la lunette.", "Aucun dommage visible."],
    "de": ["Normale Gebrauchsspuren.", "Leichte Kratzer an der Lünette.", "Keine sichtbaren Schäden."],
    "it": ["Normali segni d'uso.", "Nessun danno visibile."],
    "ja": ["通常使用の小傷あり。", "目立つ傷なし。"],
    "zh_CN": ["腕表正常使用痕迹，磨损划痕等。", "表圈、表壳和表扣均有不同程度使用磨损。", "外观无明显损伤。"],
    "zh_TW": ["腕錶正常使用痕跡，磨損劃痕等。", "外觀無明顯損傷。"],
    "ar": ["آثار استعمال عادية.", "لا توجد أضرار ظاهرة."],
}
WS_NOTE = {
    "en": "{p}. {work} {wear}", "fr": "{p}. {work} {wear}", "de": "{p}. {work} {wear}", "it": "{p}. {work} {wear}",
    "ja": "{p}：{work}{wear}", "zh_CN": "{p}：{work}{wear}店铺仅代收。", "zh_TW": "{p}：{work}{wear}店鋪僅代收。", "ar": "{p}. {work} {wear}",
}


def pick(rng: np.random.Generator, options):
    return options[int(rng.integers(len(options)))]


def bank(table: dict, lang: str):
    return table.get(lang) or table["en"]


def typo(text: str, rng: np.random.Generator, rate: float) -> str:
    words = text.split(" ")
    for i, w in enumerate(words):
        if len(w) > 3 and w.isalpha() and rng.random() < rate:
            j = int(rng.integers(1, len(w) - 1))
            words[i] = w[:j] + w[j + 1] + w[j] + w[j + 2:] if rng.random() < 0.5 else w[:j] + w[j + 1:]
    return " ".join(words)


def ref_noise(ref: str, rng: np.random.Generator) -> str:
    k = rng.random()
    if k < 0.25:
        return ref.replace("-", "")
    if k < 0.45:
        return ref.replace("-", " ")
    if k < 0.65:
        d = list(ref); i = int(rng.integers(0, len(d) - 2))
        if d[i].isdigit() and d[i + 1].isdigit():
            d[i], d[i + 1] = d[i + 1], d[i]
        return "".join(d)
    if k < 0.8:
        return ref.translate(FULLWIDTH)
    if k < 0.9:
        return "#" + ref.lower()
    return ref[:-1]

A_ANSWER["specs_jewellery"].update({
    "it": "Il modello {p} è realizzato in {mat} ed è disponibile in diverse misure.", "es": "El modelo {p} está realizado en {mat} y disponible en varias tallas.",
    "ja": "{p}は{mat}製で、複数のサイズをご用意しております。", "zh_CN": "{p}采用{mat}材质，提供多种尺寸。", "zh_TW": "{p}採用{mat}材質，提供多種尺寸。",
    "ko": "{p}은(는) {mat} 소재로 여러 사이즈가 준비되어 있습니다.", "ar": "صُنع {p} من {mat} ويتوفر بعدة مقاسات.", "ru": "Модель {p} выполнена из материала {mat} и доступна в нескольких размерах.",
})
A_ANSWER["customization"].update({
    "it": "Incisione e adattamenti sono possibili sul modello {p}; il nostro atelier stima circa {lead} giorni.", "es": "El grabado y los ajustes son posibles en el modelo {p}; nuestro taller estima unos {lead} días.",
    "ja": "{p}への刻印・調整は可能で、工房での所要期間は約{lead}日です。", "zh_CN": "{p}可以刻字或调整，工坊预计约需{lead}天。", "zh_TW": "{p}可以刻字或調整，工坊預計約需{lead}天。",
    "ko": "{p}의 각인 및 조정이 가능하며, 공방 소요 기간은 약 {lead}일입니다.", "ar": "يمكن نقش {p} أو تعديله، ويقدّر مشغلنا المدة بنحو {lead} يوماً.", "ru": "Гравировка и подгонка модели {p} возможны; срок в мастерской — около {lead} дней.",
})
