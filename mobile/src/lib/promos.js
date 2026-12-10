// Home promo banners and the offers list.
//
// This is demo marketing copy for the Fuwwah pilot, not real campaigns: there
// is no discount engine behind it yet. The routes are real screens.

export const BANNERS = [
  {
    id: 'delivery',
    kicker: 'أول أوردر',
    title: 'توصيل مجاني أول طلب',
    subtitle: 'من أي مطعم في فوه',
    icon: 'bicycle-outline',
    bg: '#0F766E',
    href: '/search?type=restaurant',
  },
  {
    id: 'tuktuk',
    kicker: 'مواصلات',
    title: 'توك توك في 5 دقايق',
    subtitle: 'أرخص مشوار في البلد',
    icon: 'car-sport-outline',
    bg: '#B45309',
    href: '/ride/new?vehicle=tuktuk',
  },
  {
    id: 'grocery',
    kicker: 'بقالة',
    title: 'اطلب لحد باب البيت',
    subtitle: 'خضار وفاكهة من بقالة الحي',
    icon: 'basket-outline',
    bg: '#067647',
    href: '/search?type=shop',
  },
  {
    id: 'craft',
    kicker: 'صيانة',
    title: 'سباك وكهربائي حالاً',
    subtitle: 'أسطى موثوق من الحي',
    icon: 'construct-outline',
    bg: '#1F2328',
    href: '/services?type=craftsman',
  },
];

export const OFFERS = [
  {
    id: 'free-delivery',
    title: 'توصيل مجاني أول أوردر',
    body: 'اطلب من أي مطعم في فوه، والتوصيل علينا.',
    icon: 'bicycle-outline',
    tone: '#0F766E',
    href: '/search?type=restaurant',
  },
  {
    id: 'tuktuk-5',
    title: 'توك توك بـ 5 جنيه',
    body: 'أي مشوار جوه فوه في أول أسبوع من التطبيق.',
    icon: 'car-sport-outline',
    tone: '#B45309',
    href: '/ride/new?vehicle=tuktuk',
  },
  {
    id: 'grocery-night',
    title: 'بقالة لحد 12 بالليل',
    body: 'الطلب بيوصل لحد باب البيت، من غير ما تنزل.',
    icon: 'basket-outline',
    tone: '#067647',
    href: '/search?type=shop',
  },
  {
    id: 'craft-visit',
    title: 'معاينة السباك مجاناً',
    body: 'الأسطى يجي يشوف المشكلة ويقولك السعر قبل ما يشتغل.',
    icon: 'construct-outline',
    tone: '#1F2328',
    href: '/services?type=craftsman',
  },
  {
    id: 'teacher-trial',
    title: 'أول حصة مجانية',
    body: 'جرب المدرس قبل ما تدفع، لدروس ابتدائي وإعدادي.',
    icon: 'school-outline',
    tone: '#7C3AED',
    href: '/services?type=teacher',
  },
  {
    id: 'pharmacy',
    title: 'دواك لحد البيت',
    body: 'ابعت الروشتة والطلب يوصلك في نص ساعة.',
    icon: 'medkit-outline',
    tone: '#B42318',
    href: '/search?type=shop',
  },
];
