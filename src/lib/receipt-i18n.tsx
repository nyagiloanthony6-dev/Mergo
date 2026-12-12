// Bilingual labels for printed receipts: English + the branch's second language.
// Translations are short standard business terms; have local staff review them once.

export const RECEIPT_LANGUAGES: { code: string; name: string }[] = [
  { code: "zh", name: "Chinese (中文)" },
  { code: "hi", name: "Hindi (हिन्दी)" },
  { code: "ar", name: "Arabic (العربية)" },
  { code: "tr", name: "Turkish (Türkçe)" },
  { code: "fr", name: "French (Français)" },
  { code: "sw", name: "Swahili (Kiswahili)" },
];

type Dict = Record<string, string>;

const T: Record<string, Dict> = {
  goods_receipt: { zh: "收货单", hi: "माल प्राप्ति रसीद", ar: "إيصال استلام البضائع", tr: "Mal Kabul Makbuzu", fr: "Reçu de marchandises", sw: "Stakabadhi ya Mizigo" },
  payment_receipt: { zh: "付款收据", hi: "भुगतान रसीद", ar: "إيصال دفع", tr: "Ödeme Makbuzu", fr: "Reçu de paiement", sw: "Stakabadhi ya Malipo" },
  receipt_no: { zh: "单号", hi: "रसीद संख्या", ar: "رقم الإيصال", tr: "Makbuz no.", fr: "N° de reçu", sw: "Namba ya stakabadhi" },
  date: { zh: "日期", hi: "दिनांक", ar: "التاريخ", tr: "Tarih", fr: "Date", sw: "Tarehe" },
  customer: { zh: "客户", hi: "ग्राहक", ar: "العميل", tr: "Müşteri", fr: "Client", sw: "Mteja" },
  phone: { zh: "电话", hi: "फ़ोन", ar: "الهاتف", tr: "Telefon", fr: "Téléphone", sw: "Simu" },
  received_at: { zh: "收货地点", hi: "प्राप्ति स्थान", ar: "مكان الاستلام", tr: "Teslim alınan yer", fr: "Reçu à", sw: "Imepokelewa" },
  collect_at: { zh: "坦桑尼亚提货地点", hi: "तंज़ानिया में डिलीवरी स्थान", ar: "مكان التسليم في تنزانيا", tr: "Tanzanya'da teslim yeri", fr: "Retrait en Tanzanie", sw: "Kuchukua Tanzania" },
  item: { zh: "货物", hi: "सामान", ar: "البضاعة", tr: "Mal", fr: "Article", sw: "Bidhaa" },
  packages: { zh: "件数", hi: "पैकेज", ar: "الطرود", tr: "Koli", fr: "Colis", sw: "Mizigo" },
  cbm: { zh: "立方", hi: "सीबीएम", ar: "CBM", tr: "m³", fr: "m³", sw: "CBM" },
  kg: { zh: "公斤", hi: "किग्रा", ar: "كغ", tr: "kg", fr: "kg", sw: "kg" },
  charged_by: { zh: "计费方式", hi: "शुल्क आधार", ar: "أساس الرسوم", tr: "Ücret esası", fr: "Base de facturation", sw: "Kipimo cha bei" },
  amount: { zh: "金额", hi: "राशि", ar: "المبلغ", tr: "Tutar", fr: "Montant", sw: "Kiasi" },
  total: { zh: "合计", hi: "कुल", ar: "الإجمالي", tr: "Toplam", fr: "Total", sw: "Jumla" },
  paid: { zh: "已付", hi: "भुगतान किया", ar: "المدفوع", tr: "Ödenen", fr: "Payé", sw: "Kilicholipwa" },
  balance: { zh: "余额", hi: "शेष", ar: "الرصيد المتبقي", tr: "Kalan", fr: "Solde", sw: "Salio" },
  discount: { zh: "特价优惠", hi: "विशेष छूट", ar: "خصم خاص", tr: "Özel indirim", fr: "Remise spéciale", sw: "Punguzo maalum" },
  received_by: { zh: "收货人（员工）", hi: "प्राप्तकर्ता (कर्मचारी)", ar: "المستلم (الموظف)", tr: "Teslim alan (personel)", fr: "Reçu par (agent)", sw: "Aliyepokea (mfanyakazi)" },
  customer_signature: { zh: "客户签名", hi: "ग्राहक हस्ताक्षर", ar: "توقيع العميل", tr: "Müşteri imzası", fr: "Signature du client", sw: "Sahihi ya mteja" },
  amount_paid: { zh: "付款金额", hi: "भुगतान राशि", ar: "المبلغ المدفوع", tr: "Ödenen tutar", fr: "Montant payé", sw: "Kiasi kilicholipwa" },
  received_from: { zh: "付款人", hi: "भुगतानकर्ता", ar: "استلمنا من", tr: "Ödeyen", fr: "Reçu de", sw: "Imepokelewa kutoka" },
  for_shipment: { zh: "货运单号", hi: "शिपमेंट", ar: "الشحنة", tr: "Sevkiyat", fr: "Expédition", sw: "Mzigo namba" },
  method: { zh: "付款方式", hi: "भुगतान का तरीका", ar: "طريقة الدفع", tr: "Ödeme şekli", fr: "Mode de paiement", sw: "Njia ya malipo" },
  reference: { zh: "参考号", hi: "संदर्भ", ar: "المرجع", tr: "Referans", fr: "Référence", sw: "Kumbukumbu" },
  exchange_rate: { zh: "汇率", hi: "विनिमय दर", ar: "سعر الصرف", tr: "Döviz kuru", fr: "Taux de change", sw: "Kiwango cha kubadilisha" },
  total_charge: { zh: "总运费", hi: "कुल शुल्क", ar: "إجمالي الرسوم", tr: "Toplam ücret", fr: "Total des frais", sw: "Jumla ya gharama" },
  paid_to_date: { zh: "累计已付", hi: "अब तक भुगतान", ar: "المدفوع حتى الآن", tr: "Bugüne kadar ödenen", fr: "Payé à ce jour", sw: "Kilicholipwa hadi sasa" },
  balance_after: { zh: "付款后余额", hi: "भुगतान के बाद शेष", ar: "الرصيد بعد الدفع", tr: "Ödeme sonrası kalan", fr: "Solde après paiement", sw: "Salio baada ya malipo" },
  paid_in_full: { zh: "已全额付清", hi: "पूर्ण भुगतान", ar: "مدفوع بالكامل", tr: "Tamamı ödendi", fr: "Payé intégralement", sw: "Imelipwa yote" },
  cashier: { zh: "收款人", hi: "कैशियर", ar: "أمين الصندوق", tr: "Kasiyer", fr: "Caissier", sw: "Mpokea fedha" },
  keep_receipt: {
    zh: "请保留此收据。凭收据号和电话可在线查询货物。",
    hi: "यह रसीद संभाल कर रखें। रसीद संख्या और फ़ोन से अपना माल ऑनलाइन ट्रैक करें।",
    ar: "احتفظ بهذا الإيصال. تتبع شحنتك عبر الإنترنت برقم الإيصال ورقم الهاتف.",
    tr: "Bu makbuzu saklayın. Makbuz numarası ve telefonunuzla kargonuzu çevrimiçi takip edin.",
    fr: "Conservez ce reçu. Suivez votre envoi en ligne avec le n° de reçu et votre téléphone.",
    sw: "Hifadhi stakabadhi hii. Fuatilia mzigo wako mtandaoni kwa namba ya stakabadhi na simu yako.",
  },
};

const EN: Dict = {
  goods_receipt: "GOODS RECEIPT", payment_receipt: "PAYMENT RECEIPT", receipt_no: "Receipt no.", date: "Date",
  customer: "Customer", phone: "Phone", received_at: "Received at", collect_at: "Collect in Tanzania at",
  item: "Item", packages: "Pkgs", cbm: "CBM", kg: "KG", charged_by: "Charged by", amount: "Amount", total: "Total",
  paid: "Paid", balance: "Balance", discount: "Special rate discount", received_by: "Received by (staff)",
  customer_signature: "Customer signature", amount_paid: "Amount paid", received_from: "Received from",
  for_shipment: "For shipment", method: "Method", reference: "Reference", exchange_rate: "Exchange rate",
  total_charge: "Total charge", paid_to_date: "Paid to date", balance_after: "Balance after this payment",
  paid_in_full: "PAID IN FULL", cashier: "Cashier",
  keep_receipt: "Keep this receipt. Track your cargo online with the receipt number and your phone.",
};

/** English label with the second language underneath / beside it. */
export function L({ k, lang, inline }: { k: keyof typeof EN | string; lang?: string | null; inline?: boolean }) {
  const en = EN[k] ?? k;
  const other = lang ? T[k]?.[lang] : undefined;
  if (!other) return <>{en}</>;
  return inline ? (
    <>{en}<span className="font-normal opacity-70"> / </span><span dir={lang === "ar" ? "rtl" : undefined} className="font-normal opacity-70">{other}</span></>
  ) : (
    <>
      {en}
      <span dir={lang === "ar" ? "rtl" : undefined} className="block text-[0.85em] font-normal leading-tight opacity-70">{other}</span>
    </>
  );
}
