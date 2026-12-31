"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type Language = "en" | "es" | "fr" | "de" | "ro" | "it" | "nl";

export type LanguageOption = {
  code: Language;
  label: string;
  short: string;
  /** True only for locales with a complete UI translation */
  ready: boolean;
};

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "en", label: "English", short: "EN", ready: true },
  { code: "es", label: "Español", short: "ES", ready: false },
  { code: "fr", label: "Français", short: "FR", ready: false },
  { code: "de", label: "Deutsch", short: "DE", ready: false },
  { code: "it", label: "Italiano", short: "IT", ready: false },
  { code: "nl", label: "Nederlands", short: "NL", ready: false },
  { code: "ro", label: "Română", short: "RO", ready: false },
];

/** Only English is fully supported for now. */
export function isLanguageReady(code: Language): boolean {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code)?.ready === true;
}

export function getLanguageOption(code: Language): LanguageOption | undefined {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code);
}

/** Dropdown label — marks incomplete locales without cluttering English. */
export function formatLanguageOptionLabel(lang: LanguageOption): string {
  if (lang.ready) return `${lang.short} — ${lang.label}`;
  return `${lang.short} — ${lang.label} (Coming soon)`;
}

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: string) => string;
  /** True when the selected language has full UI support */
  isLangReady: boolean;
}

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

// Simple translation dictionary for MVP
const translations: Record<Language, Record<string, string>> = {
  en: {
    // Header / Nav
    "nav.home": "Home",
    "nav.marketplace": "Marketplace",
    "nav.affiliates": "Affiliates",
    "nav.about": "About",
    "header.signin": "Sign in",
    "header.getstarted": "Get started",
    "header.dashboard": "Dashboard",

    // Homepage
    "home.badge": "Sustainable marketplace + affiliates",
    "home.headline": "Root the future.",
    "home.headline2": "Shop sustainably. Earn rewards.",
    "home.subheadline": "Discover planet-positive products scored for materials, makers, and carbon care. Earn gold rewards on every purchase and build passive income by sharing your favorite finds.",
    "home.cta.shop": "Shop the marketplace",
    "home.cta.affiliate": "Start earning as an affiliate",
    "home.trust": "Joined by 12k+ conscious shoppers",
    "home.why.title": "Why Forest Buddies?",
    "home.why.subtitle": "One platform for ethical commerce and transparent affiliate earnings.",
    "home.feature1.title": "Eco-scored sustainable brands",
    "home.feature1.desc": "Every product is vetted for eco materials, fair labor, and carbon-conscious shipping.",
    "home.feature2.title": "Rewards that grow roots",
    "home.feature2.desc": "Earn gold-accent rewards on purchases and unlock affiliate tiers as you refer conscious shoppers.",
    "home.feature3.title": "Affiliate dashboard",
    "home.feature3.desc": "Track clicks, conversions, and payouts in one place—built for creators and community leaders.",
    "home.featured.title": "Featured sustainable products",
    "home.impact.title": "Our collective impact",
    "home.impact.subtitle": "Real numbers from the Forest Buddies community.",
    "home.affiliate.title": "Turn your network into positive impact—and income.",
    "home.affiliate.cta": "Become an affiliate",
    "home.affiliate.learn": "Learn more",

    // Marketplace
    "marketplace.title": "Shop sustainable goods",
    "marketplace.subtitle": "Every item is handpicked for low environmental impact and high quality.",
    "marketplace.search": "Search products…",
    "marketplace.filter.category": "Category",
    "marketplace.filter.minprice": "Min price",
    "marketplace.filter.maxprice": "Max price",
    "marketplace.filter.ecoscore": "Min eco score",
    "marketplace.results": "Showing {count}",
    "marketplace.sort": "Sorted by eco score (highest first)",
    "marketplace.empty": "No products match your current filters.",
    "marketplace.clear": "Reset filters",
    "marketplace.add": "Add to cart",
    "marketplace.added": "Added ✓",
    "marketplace.addmore": "Added to cart",
    "marketplace.incart": "In cart: {qty}",
    "marketplace.loadmore": "Load more",
    "marketplace.showingbatch": "Showing {shown} of {total}",
    "marketplace.allshown": "All {total} listings",
    "marketplace.rent.title": "Rent Sustainable Gear",
    "marketplace.rent.subtitle": "Borrow high-quality eco gear instead of buying.",
    "marketplace.rent.duration": "Choose duration",
    "marketplace.rent.impact": "Plants {count} trees with every rental",
    "marketplace.rent.now": "Rent now",
    "marketplace.rent.added": "Added ✓",

    // Cart
    "cart.title": "Your Cart",
    "cart.empty": "Your cart is empty.",
    "cart.empty.hint": "Add sustainable products from the marketplace.",
    "cart.subtotal": "Subtotal",
    "cart.checkout": "Checkout — plant more good",
    "cart.continue": "Continue shopping",

    // Checkout
    "checkout.title": "Checkout",
    "checkout.summary": "Order Summary",
    "checkout.subtotal": "Subtotal",
    "checkout.total": "Total",
    "checkout.shipping": "Shipping Details",
    "checkout.payment": "Payment",
    "checkout.payment.hint": "This is a demo. No real payment is processed.",
    "checkout.place": "Place Order — Plant More Good",
    "checkout.processing": "Processing...",
    "checkout.trees.title": "Plant Trees",
    "checkout.trees.desc": "Add a donation to plant trees. Every tree offsets ~{kg} kg of CO₂.",
    "checkout.trees.impact": "You’re planting {count} tree{plural} (+£{cost}) — offsetting ~{co2} kg CO₂ 🌍",
    "checkout.roundup.5": "Round up +£5",
    "checkout.roundup.10": "Round up +£10",

    // Confirmation
    "confirmation.title": "Order placed!",
    "confirmation.subtitle": "Thank you for supporting sustainable brands.",
    "confirmation.order": "Order number",
    "confirmation.delivery": "Estimated delivery",
    "confirmation.trees": "You planted {count} tree{plural} (+£{cost}) — thank you!",
    "confirmation.continue": "Continue shopping",
    "confirmation.dashboard": "View your dashboard",

    // Dashboard
    "dashboard.trees.title": "Trees Planted",
    "dashboard.trees.subtitle": "From your checkout donations this year.",
    "dashboard.trees.impact": "+{co2} kg CO₂ offset • {forests} forests supported",
    "dashboard.trees.hint": "Every tree you plant at checkout helps restore ecosystems.",
  },

  es: {
    // Header / Nav
    "nav.home": "Inicio",
    "nav.marketplace": "Mercado",
    "nav.affiliates": "Afiliados",
    "nav.about": "Nosotros",
    "header.signin": "Iniciar sesión",
    "header.getstarted": "Comenzar",
    "header.dashboard": "Panel",

    // Homepage
    "home.badge": "Mercado sostenible + afiliados",
    "home.headline": "Cultiva el futuro.",
    "home.headline2": "Compra sostenible. Gana recompensas.",
    "home.subheadline": "Descubre productos positivos para el planeta de marcas eco verificadas. Gana recompensas de oro en cada compra y genera ingresos compartiendo tus favoritos.",
    "home.cta.shop": "Explorar el mercado",
    "home.cta.affiliate": "Comienza a ganar como afiliado",
    "home.trust": "Únete a más de 12k personas conscientes",
    "home.why.title": "¿Por qué Forest Buddies?",
    "home.why.subtitle": "Una plataforma para comercio ético y ganancias transparentes de afiliados.",
    "home.feature1.title": "Marcas sostenibles verificadas",
    "home.feature1.desc": "Cada producto es revisado por materiales ecológicos, trabajo justo y envíos conscientes con el carbono.",
    "home.feature2.title": "Recompensas que crecen",
    "home.feature2.desc": "Gana recompensas doradas en tus compras y desbloquea niveles de afiliado al recomendar a compradores conscientes.",
    "home.feature3.title": "Panel de afiliados",
    "home.feature3.desc": "Rastrea clics, conversiones y pagos en un solo lugar — hecho para creadores y líderes comunitarios.",
    "home.featured.title": "Productos sostenibles destacados",
    "home.impact.title": "Nuestro impacto colectivo",
    "home.impact.subtitle": "Números reales de la comunidad Forest Buddies.",
    "home.affiliate.title": "Convierte tu red en impacto positivo — e ingresos.",
    "home.affiliate.cta": "Conviértete en afiliado",
    "home.affiliate.learn": "Saber más",

    // Marketplace
    "marketplace.title": "Compra productos sostenibles",
    "marketplace.subtitle": "Cada artículo es seleccionado por su bajo impacto ambiental y alta calidad.",
    "marketplace.search": "Buscar nombre, descripción o categoría...",
    "marketplace.filter.category": "Categoría",
    "marketplace.filter.minprice": "Precio mínimo",
    "marketplace.filter.maxprice": "Precio máximo",
    "marketplace.filter.ecoscore": "Puntuación eco mínima",
    "marketplace.results": "Mostrando {count} productos",
    "marketplace.sort": "Ordenado por puntuación eco (mayor primero)",
    "marketplace.empty": "Ningún producto coincide con tus filtros.",
    "marketplace.clear": "Restablecer filtros",
    "marketplace.add": "Añadir al carrito",
    "marketplace.added": "Añadido ✓",
    "marketplace.addmore": "Añadido al carrito",
    "marketplace.incart": "En carrito: {qty}",
    "marketplace.loadmore": "Cargar más",
    "marketplace.showingbatch": "Mostrando {shown} de {total}",
    "marketplace.allshown": "Las {total} fichas",
    "marketplace.rent.title": "Alquila equipo sostenible",
    "marketplace.rent.subtitle": "Pide prestado equipo eco de calidad en vez de comprar.",
    "marketplace.rent.duration": "Elige duración",
    "marketplace.rent.impact": "Planta {count} árboles con cada alquiler",
    "marketplace.rent.now": "Alquilar ahora",
    "marketplace.rent.added": "Añadido ✓",

    // Cart
    "cart.title": "Tu Carrito",
    "cart.empty": "Tu carrito está vacío.",
    "cart.empty.hint": "Añade productos sostenibles desde el mercado.",
    "cart.subtotal": "Subtotal",
    "cart.checkout": "Pagar — planta más bien",
    "cart.continue": "Seguir comprando",

    // Checkout
    "checkout.title": "Pagar",
    "checkout.summary": "Resumen del pedido",
    "checkout.subtotal": "Subtotal",
    "checkout.total": "Total",
    "checkout.shipping": "Datos de envío",
    "checkout.payment": "Pago",
    "checkout.payment.hint": "Esto es una demo. No se procesa ningún pago real.",
    "checkout.place": "Realizar pedido — Planta más bien",
    "checkout.processing": "Procesando...",
    "checkout.trees.title": "Plantar Árboles",
    "checkout.trees.desc": "Añade una donación para plantar árboles. Cada árbol compensa ~{kg} kg de CO₂.",
    "checkout.trees.impact": "Estás plantando {count} árbol{plural} (+£{cost}) — compensando ~{co2} kg CO₂ 🌍",
    "checkout.roundup.5": "Redondear +£5",
    "checkout.roundup.10": "Redondear +£10",

    // Confirmation
    "confirmation.title": "¡Pedido realizado!",
    "confirmation.subtitle": "Gracias por apoyar marcas sostenibles.",
    "confirmation.order": "Número de pedido",
    "confirmation.delivery": "Entrega estimada",
    "confirmation.trees": "Plantaste {count} árbol{plural} (+£{cost}) — ¡gracias!",
    "confirmation.continue": "Seguir comprando",
    "confirmation.dashboard": "Ver tu panel",

    // Dashboard
    "dashboard.trees.title": "Árboles Plantados",
    "dashboard.trees.subtitle": "De tus donaciones en el checkout este año.",
    "dashboard.trees.impact": "+{co2} kg CO₂ compensados • {forests} bosques apoyados",
    "dashboard.trees.hint": "Cada árbol que plantas en el checkout ayuda a restaurar ecosistemas.",
  },

  // French
  fr: {
    "nav.home": "Accueil",
    "nav.marketplace": "Marché",
    "nav.affiliates": "Affiliés",
    "nav.about": "À propos",
    "header.signin": "Se connecter",
    "header.getstarted": "Commencer",
    "header.dashboard": "Tableau de bord",

    "home.badge": "Marché durable + affiliés",
    "home.headline": "Cultivons l’avenir.",
    "home.headline2": "Achetez durable. Gagnez des récompenses.",
    "home.subheadline": "Découvrez des produits positifs pour la planète issus de marques éco-vérifiées.",
    "home.cta.shop": "Explorer le marché",
    "home.cta.affiliate": "Devenir affilié",
    "home.trust": "Rejoignez plus de 12k personnes conscientes",
    "home.why.title": "Pourquoi Forest Buddies ?",
    "home.why.subtitle": "Une seule plateforme pour un commerce éthique et des revenus transparents.",
    "home.feature1.title": "Marques durables vérifiées",
    "home.feature1.desc": "Chaque produit est examiné pour ses matériaux écologiques et son impact carbone.",
    "home.feature2.title": "Récompenses qui grandissent",
    "home.feature2.desc": "Gagnez des récompenses or et débloquez des niveaux d’affiliation.",
    "home.feature3.title": "Tableau de bord affilié",
    "home.feature3.desc": "Suivez clics, conversions et paiements en un seul endroit.",
    "home.featured.title": "Produits durables en vedette",
    "home.impact.title": "Notre impact collectif",
    "home.impact.subtitle": "Chiffres réels de la communauté Forest Buddies.",
    "home.affiliate.title": "Transformez votre réseau en impact positif — et en revenus.",
    "home.affiliate.cta": "Devenir affilié",
    "home.affiliate.learn": "En savoir plus",

    "marketplace.title": "Achetez des produits durables",
    "marketplace.subtitle": "Chaque article est sélectionné pour son faible impact environnemental.",
    "marketplace.search": "Rechercher nom, description ou catégorie...",
    "marketplace.filter.category": "Catégorie",
    "marketplace.filter.minprice": "Prix min",
    "marketplace.filter.maxprice": "Prix max",
    "marketplace.filter.ecoscore": "Score éco min",
    "marketplace.results": "{count} produits affichés",
    "marketplace.sort": "Triés par score éco (plus élevé en premier)",
    "marketplace.empty": "Aucun produit ne correspond à vos filtres.",
    "marketplace.clear": "Réinitialiser",
    "marketplace.add": "Ajouter au panier",
    "marketplace.added": "Ajouté ✓",
    "marketplace.addmore": "Ajouté au panier",
    "marketplace.incart": "Dans le panier : {qty}",
    "marketplace.loadmore": "Voir plus",
    "marketplace.showingbatch": "{shown} sur {total} affichés",
    "marketplace.allshown": "Les {total} fiches",
    "marketplace.rent.title": "Louer du matériel durable",
    "marketplace.rent.subtitle": "Empruntez du matériel éco de qualité au lieu d’acheter.",
    "marketplace.rent.duration": "Choisir la durée",
    "marketplace.rent.impact": "Plante {count} arbres par location",
    "marketplace.rent.now": "Louer maintenant",
    "marketplace.rent.added": "Ajouté ✓",

    "cart.title": "Votre Panier",
    "cart.empty": "Votre panier est vide.",
    "cart.empty.hint": "Ajoutez des produits durables depuis le marché.",
    "cart.subtotal": "Sous-total",
    "cart.checkout": "Payer — planter plus de bien",
    "cart.continue": "Continuer mes achats",

    "checkout.title": "Paiement",
    "checkout.summary": "Résumé de la commande",
    "checkout.subtotal": "Sous-total",
    "checkout.total": "Total",
    "checkout.shipping": "Adresse de livraison",
    "checkout.payment": "Paiement",
    "checkout.payment.hint": "Ceci est une démo. Aucun paiement réel n’est traité.",
    "checkout.place": "Passer la commande — Planter plus de bien",
    "checkout.processing": "Traitement en cours...",
    "checkout.trees.title": "Planter des arbres",
    "checkout.trees.desc": "Ajoutez un don pour planter des arbres. Chaque arbre compense ~{kg} kg de CO₂.",
    "checkout.trees.impact": "Vous plantez {count} arbre{plural} (+£{cost}) — compensation ~{co2} kg CO₂ 🌍",
    "checkout.roundup.5": "Arrondir +£5",
    "checkout.roundup.10": "Arrondir +£10",

    "confirmation.title": "Commande passée !",
    "confirmation.subtitle": "Merci de soutenir les marques durables.",
    "confirmation.order": "Numéro de commande",
    "confirmation.delivery": "Livraison estimée",
    "confirmation.trees": "Vous avez planté {count} arbre{plural} (+£{cost}) — merci !",
    "confirmation.continue": "Continuer mes achats",
    "confirmation.dashboard": "Voir mon tableau de bord",

    "dashboard.trees.title": "Arbres Plantés",
    "dashboard.trees.subtitle": "Grâce à vos dons lors du paiement cette année.",
    "dashboard.trees.impact": "+{co2} kg CO₂ compensés • {forests} forêts soutenues",
    "dashboard.trees.hint": "Chaque arbre que vous plantez aide à restaurer les écosystèmes.",
  },

  // German
  de: {
    "nav.home": "Start",
    "nav.marketplace": "Marktplatz",
    "nav.affiliates": "Affiliate",
    "nav.about": "Über uns",
    "header.signin": "Anmelden",
    "header.getstarted": "Loslegen",
    "header.dashboard": "Dashboard",

    "home.badge": "Nachhaltiger Marktplatz + Affiliate",
    "home.headline": "Die Zukunft wurzeln.",
    "home.headline2": "Nachhaltig einkaufen. Belohnungen verdienen.",
    "home.subheadline": "Entdecke planetenpositive Produkte von verifizierten Eco-Marken.",
    "home.cta.shop": "Marktplatz entdecken",
    "home.cta.affiliate": "Als Affiliate starten",
    "home.trust": "Über 12k bewusste Käufer sind dabei",
    "home.why.title": "Warum Forest Buddies?",
    "home.why.subtitle": "Eine Plattform für ethischen Handel und transparente Affiliate-Einnahmen.",
    "home.feature1.title": "Verifizierte nachhaltige Marken",
    "home.feature1.desc": "Jedes Produkt wird auf ökologische Materialien und fairen Handel geprüft.",
    "home.feature2.title": "Belohnungen, die wachsen",
    "home.feature2.desc": "Verdiene Gold-Belohnungen und schalte Affiliate-Stufen frei.",
    "home.feature3.title": "Affiliate-Dashboard",
    "home.feature3.desc": "Verfolge Klicks, Conversions und Auszahlungen an einem Ort.",
    "home.featured.title": "Ausgewählte nachhaltige Produkte",
    "home.impact.title": "Unser gemeinsamer Impact",
    "home.impact.subtitle": "Echte Zahlen aus der Forest Buddies-Community.",
    "home.affiliate.title": "Verwandle dein Netzwerk in positiven Impact – und Einkommen.",
    "home.affiliate.cta": "Affiliate werden",
    "home.affiliate.learn": "Mehr erfahren",

    "marketplace.title": "Nachhaltige Produkte kaufen",
    "marketplace.subtitle": "Jeder Artikel wurde auf geringen Umwelteinfluss geprüft.",
    "marketplace.search": "Name, Beschreibung oder Kategorie suchen...",
    "marketplace.filter.category": "Kategorie",
    "marketplace.filter.minprice": "Min. Preis",
    "marketplace.filter.maxprice": "Max. Preis",
    "marketplace.filter.ecoscore": "Min. Eco-Score",
    "marketplace.results": "{count} Produkte angezeigt",
    "marketplace.sort": "Sortiert nach Eco-Score (höchster zuerst)",
    "marketplace.empty": "Keine Produkte passen zu deinen Filtern.",
    "marketplace.clear": "Filter zurücksetzen",
    "marketplace.add": "In den Warenkorb",
    "marketplace.added": "Hinzugefügt ✓",
    "marketplace.addmore": "In den Warenkorb gelegt",
    "marketplace.incart": "Im Warenkorb: {qty}",
    "marketplace.loadmore": "Mehr laden",
    "marketplace.showingbatch": "{shown} von {total} angezeigt",
    "marketplace.allshown": "Alle {total} Einträge",
    "marketplace.rent.title": "Nachhaltiges Equipment mieten",
    "marketplace.rent.subtitle": "Leihe hochwertiges Eco-Equipment statt es zu kaufen.",
    "marketplace.rent.duration": "Dauer wählen",
    "marketplace.rent.impact": "Pflanzt {count} Bäume pro Miete",
    "marketplace.rent.now": "Jetzt mieten",
    "marketplace.rent.added": "Hinzugefügt ✓",

    "cart.title": "Dein Warenkorb",
    "cart.empty": "Dein Warenkorb ist leer.",
    "cart.empty.hint": "Füge nachhaltige Produkte aus dem Marktplatz hinzu.",
    "cart.subtotal": "Zwischensumme",
    "cart.checkout": "Zur Kasse — mehr Gutes pflanzen",
    "cart.continue": "Weiter einkaufen",

    "checkout.title": "Zur Kasse",
    "checkout.summary": "Bestellübersicht",
    "checkout.subtotal": "Zwischensumme",
    "checkout.total": "Gesamt",
    "checkout.shipping": "Lieferadresse",
    "checkout.payment": "Zahlung",
    "checkout.payment.hint": "Dies ist eine Demo. Es wird keine echte Zahlung verarbeitet.",
    "checkout.place": "Bestellung aufgeben — Mehr Gutes pflanzen",
    "checkout.processing": "Wird verarbeitet...",
    "checkout.trees.title": "Bäume pflanzen",
    "checkout.trees.desc": "Spende, um Bäume zu pflanzen. Jeder Baum gleicht ~{kg} kg CO₂ aus.",
    "checkout.trees.impact": "Du pflanzt {count} Baum{plural} (+£{cost}) — gleicht ~{co2} kg CO₂ aus 🌍",
    "checkout.roundup.5": "Aufrunden +£5",
    "checkout.roundup.10": "Aufrunden +£10",

    "confirmation.title": "Bestellung aufgegeben!",
    "confirmation.subtitle": "Danke, dass du nachhaltige Marken unterstützt.",
    "confirmation.order": "Bestellnummer",
    "confirmation.delivery": "Voraussichtliche Lieferung",
    "confirmation.trees": "Du hast {count} Baum{plural} gepflanzt (+£{cost}) — danke!",
    "confirmation.continue": "Weiter einkaufen",
    "confirmation.dashboard": "Zum Dashboard",

    "dashboard.trees.title": "Gepflanzte Bäume",
    "dashboard.trees.subtitle": "Aus deinen Spenden beim Checkout dieses Jahr.",
    "dashboard.trees.impact": "+{co2} kg CO₂ ausgeglichen • {forests} Wälder unterstützt",
    "dashboard.trees.hint": "Jeder Baum, den du pflanzt, hilft, Ökosysteme wiederherzustellen.",
  },

  // Romanian
  ro: {
    "nav.home": "Acasă",
    "nav.marketplace": "Piață",
    "nav.affiliates": "Afiliere",
    "nav.about": "Despre noi",
    "header.signin": "Conectează-te",
    "header.getstarted": "Începe",
    "header.dashboard": "Panou",

    "home.badge": "Piață sustenabilă + afiliere",
    "home.headline": "Rădăcinile viitorului.",
    "home.headline2": "Cumpără sustenabil. Câștigă recompense.",
    "home.subheadline": "Descoperă produse pozitive pentru planetă de la branduri eco verificate.",
    "home.cta.shop": "Explorează piața",
    "home.cta.affiliate": "Devino afiliat",
    "home.trust": "Alătură-te celor peste 12k cumpărători conștienți",
    "home.why.title": "De ce Forest Buddies?",
    "home.why.subtitle": "O singură platformă pentru comerț etic și venituri transparente.",
    "home.feature1.title": "Branduri sustenabile verificate",
    "home.feature1.desc": "Fiecare produs este verificat pentru materiale eco și impact redus.",
    "home.feature2.title": "Recompense care cresc",
    "home.feature2.desc": "Câștigă recompense aurii și deblochează niveluri de afiliere.",
    "home.feature3.title": "Panou de afiliere",
    "home.feature3.desc": "Urmărește clicuri, conversii și plăți într-un singur loc.",
    "home.featured.title": "Produse sustenabile recomandate",
    "home.impact.title": "Impactul nostru colectiv",
    "home.impact.subtitle": "Numere reale din comunitatea Forest Buddies.",
    "home.affiliate.title": "Transformă-ți rețeaua în impact pozitiv — și venituri.",
    "home.affiliate.cta": "Devino afiliat",
    "home.affiliate.learn": "Află mai multe",

    "marketplace.title": "Cumpără produse sustenabile",
    "marketplace.subtitle": "Fiecare articol este ales pentru impact redus asupra mediului.",
    "marketplace.search": "Caută nume, descriere sau categorie...",
    "marketplace.filter.category": "Categorie",
    "marketplace.filter.minprice": "Preț minim",
    "marketplace.filter.maxprice": "Preț maxim",
    "marketplace.filter.ecoscore": "Scor eco minim",
    "marketplace.results": "{count} produse afișate",
    "marketplace.sort": "Sortate după scor eco (cel mai mare primul)",
    "marketplace.empty": "Niciun produs nu se potrivește filtrelor tale.",
    "marketplace.clear": "Resetează filtrele",
    "marketplace.add": "Adaugă în coș",
    "marketplace.added": "Adăugat ✓",
    "marketplace.addmore": "Adăugat în coș",
    "marketplace.incart": "În coș: {qty}",
    "marketplace.loadmore": "Încarcă mai multe",
    "marketplace.showingbatch": "Se afișează {shown} din {total}",
    "marketplace.allshown": "Toate cele {total} listări",
    "marketplace.rent.title": "Închiriază echipament sustenabil",
    "marketplace.rent.subtitle": "Împrumută echipament eco de calitate în loc să cumperi.",
    "marketplace.rent.duration": "Alege durata",
    "marketplace.rent.impact": "Plantează {count} copaci la fiecare închiriere",
    "marketplace.rent.now": "Închiriază acum",
    "marketplace.rent.added": "Adăugat ✓",

    "cart.title": "Coșul tău",
    "cart.empty": "Coșul tău este gol.",
    "cart.empty.hint": "Adaugă produse sustenabile din piață.",
    "cart.subtotal": "Subtotal",
    "cart.checkout": "Plătește — plantează mai mult bine",
    "cart.continue": "Continuă cumpărăturile",

    "checkout.title": "Plată",
    "checkout.summary": "Rezumat comandă",
    "checkout.subtotal": "Subtotal",
    "checkout.total": "Total",
    "checkout.shipping": "Adresă de livrare",
    "checkout.payment": "Plată",
    "checkout.payment.hint": "Aceasta este o demonstrație. Nu se procesează nicio plată reală.",
    "checkout.place": "Plasează comanda — Plantează mai mult bine",
    "checkout.processing": "Se procesează...",
    "checkout.trees.title": "Plantează copaci",
    "checkout.trees.desc": "Donează pentru a planta copaci. Fiecare copac compensează ~{kg} kg CO₂.",
    "checkout.trees.impact": "Plantezi {count} copac{plural} (+£{cost}) — compensezi ~{co2} kg CO₂ 🌍",
    "checkout.roundup.5": "Rotunjește +£5",
    "checkout.roundup.10": "Rotunjește +£10",

    "confirmation.title": "Comandă plasată!",
    "confirmation.subtitle": "Mulțumim că susții branduri sustenabile.",
    "confirmation.order": "Număr comandă",
    "confirmation.delivery": "Livrare estimată",
    "confirmation.trees": "Ai plantat {count} copac{plural} (+£{cost}) — mulțumim!",
    "confirmation.continue": "Continuă cumpărăturile",
    "confirmation.dashboard": "Vezi panoul tău",

    "dashboard.trees.title": "Copaci plantați",
    "dashboard.trees.subtitle": "Din donațiile tale la checkout în acest an.",
    "dashboard.trees.impact": "+{co2} kg CO₂ compensat • {forests} păduri susținute",
    "dashboard.trees.hint": "Fiecare copac plantat ajută la refacerea ecosistemelor.",
  },

  // Italian
  it: {
    "nav.home": "Home",
    "nav.marketplace": "Mercato",
    "nav.affiliates": "Affiliati",
    "nav.about": "Chi siamo",
    "header.signin": "Accedi",
    "header.getstarted": "Inizia",
    "header.dashboard": "Dashboard",

    "home.badge": "Mercato sostenibile + affiliati",
    "home.headline": "Coltiviamo il futuro.",
    "home.headline2": "Acquista sostenibile. Guadagna ricompense.",
    "home.subheadline": "Scopri prodotti positivi per il pianeta da marchi eco verificati.",
    "home.cta.shop": "Esplora il mercato",
    "home.cta.affiliate": "Diventa affiliato",
    "home.trust": "Unisciti a oltre 12k acquirenti consapevoli",
    "home.why.title": "Perché Forest Buddies?",
    "home.why.subtitle": "Una sola piattaforma per il commercio etico e guadagni trasparenti.",
    "home.feature1.title": "Marchi sostenibili verificati",
    "home.feature1.desc": "Ogni prodotto è controllato per materiali eco e commercio equo.",
    "home.feature2.title": "Ricompense che crescono",
    "home.feature2.desc": "Guadagna ricompense oro e sblocca livelli di affiliazione.",
    "home.feature3.title": "Dashboard affiliati",
    "home.feature3.desc": "Traccia clic, conversioni e pagamenti in un unico posto.",
    "home.featured.title": "Prodotti sostenibili in evidenza",
    "home.impact.title": "Il nostro impatto collettivo",
    "home.impact.subtitle": "Numeri reali dalla comunità Forest Buddies.",
    "home.affiliate.title": "Trasforma la tua rete in impatto positivo — e reddito.",
    "home.affiliate.cta": "Diventa affiliato",
    "home.affiliate.learn": "Scopri di più",

    "marketplace.title": "Acquista prodotti sostenibili",
    "marketplace.subtitle": "Ogni articolo è scelto per il basso impatto ambientale.",
    "marketplace.search": "Cerca nome, descrizione o categoria...",
    "marketplace.filter.category": "Categoria",
    "marketplace.filter.minprice": "Prezzo min",
    "marketplace.filter.maxprice": "Prezzo max",
    "marketplace.filter.ecoscore": "Punteggio eco min",
    "marketplace.results": "{count} prodotti mostrati",
    "marketplace.sort": "Ordinati per punteggio eco (più alto prima)",
    "marketplace.empty": "Nessun prodotto corrisponde ai filtri.",
    "marketplace.clear": "Reimposta filtri",
    "marketplace.add": "Aggiungi al carrello",
    "marketplace.added": "Aggiunto ✓",
    "marketplace.addmore": "Aggiunto al carrello",
    "marketplace.incart": "Nel carrello: {qty}",
    "marketplace.loadmore": "Carica altri",
    "marketplace.showingbatch": "{shown} di {total} mostrati",
    "marketplace.allshown": "Tutte le {total} schede",
    "marketplace.rent.title": "Noleggia attrezzatura sostenibile",
    "marketplace.rent.subtitle": "Prendi in prestito attrezzatura eco di qualità invece di comprare.",
    "marketplace.rent.duration": "Scegli la durata",
    "marketplace.rent.impact": "Pianta {count} alberi per ogni noleggio",
    "marketplace.rent.now": "Noleggia ora",
    "marketplace.rent.added": "Aggiunto ✓",

    "cart.title": "Il tuo Carrello",
    "cart.empty": "Il tuo carrello è vuoto.",
    "cart.empty.hint": "Aggiungi prodotti sostenibili dal mercato.",
    "cart.subtotal": "Subtotale",
    "cart.checkout": "Vai al pagamento — pianta di più",
    "cart.continue": "Continua a fare acquisti",

    "checkout.title": "Pagamento",
    "checkout.summary": "Riepilogo ordine",
    "checkout.subtotal": "Subtotale",
    "checkout.total": "Totale",
    "checkout.shipping": "Indirizzo di spedizione",
    "checkout.payment": "Pagamento",
    "checkout.payment.hint": "Questa è una demo. Nessun pagamento reale viene elaborato.",
    "checkout.place": "Effettua ordine — Pianta di più",
    "checkout.processing": "Elaborazione in corso...",
    "checkout.trees.title": "Pianta Alberi",
    "checkout.trees.desc": "Aggiungi una donazione per piantare alberi. Ogni albero compensa ~{kg} kg di CO₂.",
    "checkout.trees.impact": "Stai piantando {count} albero{plural} (+£{cost}) — compensi ~{co2} kg CO₂ 🌍",
    "checkout.roundup.5": "Arrotonda +£5",
    "checkout.roundup.10": "Arrotonda +£10",

    "confirmation.title": "Ordine effettuato!",
    "confirmation.subtitle": "Grazie per aver sostenuto marchi sostenibili.",
    "confirmation.order": "Numero ordine",
    "confirmation.delivery": "Consegna stimata",
    "confirmation.trees": "Hai piantato {count} albero{plural} (+£{cost}) — grazie!",
    "confirmation.continue": "Continua a fare acquisti",
    "confirmation.dashboard": "Vai al tuo dashboard",

    "dashboard.trees.title": "Alberi Piantati",
    "dashboard.trees.subtitle": "Dalle tue donazioni al checkout quest'anno.",
    "dashboard.trees.impact": "+{co2} kg CO₂ compensati • {forests} foreste supportate",
    "dashboard.trees.hint": "Ogni albero che pianti aiuta a ripristinare gli ecosistemi.",
  },

  // Dutch
  nl: {
    "nav.home": "Home",
    "nav.marketplace": "Marktplaats",
    "nav.affiliates": "Affiliates",
    "nav.about": "Over ons",
    "header.signin": "Inloggen",
    "header.getstarted": "Beginnen",
    "header.dashboard": "Dashboard",

    "home.badge": "Duurzame marktplaats + affiliates",
    "home.headline": "Wortels voor de toekomst.",
    "home.headline2": "Shop duurzaam. Verdien beloningen.",
    "home.subheadline": "Ontdek planeet-positieve producten van geverifieerde eco-merken.",
    "home.cta.shop": "Bekijk de marktplaats",
    "home.cta.affiliate": "Word affiliate",
    "home.trust": "Al meer dan 12k bewuste shoppers",
    "home.why.title": "Waarom Forest Buddies?",
    "home.why.subtitle": "Eén platform voor ethische handel en transparante affiliate-inkomsten.",
    "home.feature1.title": "Geverifieerde duurzame merken",
    "home.feature1.desc": "Elk product wordt gecontroleerd op eco-materialen en eerlijke arbeid.",
    "home.feature2.title": "Beloningen die groeien",
    "home.feature2.desc": "Verdien gouden beloningen en ontgrendel affiliate-niveaus.",
    "home.feature3.title": "Affiliate-dashboard",
    "home.feature3.desc": "Volg klikken, conversies en uitbetalingen op één plek.",
    "home.featured.title": "Uitgelichte duurzame producten",
    "home.impact.title": "Onze collectieve impact",
    "home.impact.subtitle": "Echte cijfers uit de Forest Buddies-community.",
    "home.affiliate.title": "Maak van je netwerk positieve impact — en inkomen.",
    "home.affiliate.cta": "Word affiliate",
    "home.affiliate.learn": "Meer info",

    "marketplace.title": "Koop duurzame producten",
    "marketplace.subtitle": "Elk artikel is gekozen om lage milieu-impact.",
    "marketplace.search": "Zoek op naam, beschrijving of categorie...",
    "marketplace.filter.category": "Categorie",
    "marketplace.filter.minprice": "Min. prijs",
    "marketplace.filter.maxprice": "Max. prijs",
    "marketplace.filter.ecoscore": "Min. eco-score",
    "marketplace.results": "{count} producten getoond",
    "marketplace.sort": "Gesorteerd op eco-score (hoogste eerst)",
    "marketplace.empty": "Geen producten matchen je filters.",
    "marketplace.clear": "Filters resetten",
    "marketplace.add": "In winkelwagen",
    "marketplace.added": "Toegevoegd ✓",
    "marketplace.addmore": "Toegevoegd aan winkelwagen",
    "marketplace.incart": "In winkelwagen: {qty}",
    "marketplace.loadmore": "Meer laden",
    "marketplace.showingbatch": "{shown} van {total} getoond",
    "marketplace.allshown": "Alle {total} items",
    "marketplace.rent.title": "Huur duurzame spullen",
    "marketplace.rent.subtitle": "Leen kwaliteitsvolle eco-apparatuur in plaats van te kopen.",
    "marketplace.rent.duration": "Kies duur",
    "marketplace.rent.impact": "Plant {count} bomen bij elke huur",
    "marketplace.rent.now": "Nu huren",
    "marketplace.rent.added": "Toegevoegd ✓",

    "cart.title": "Je winkelwagen",
    "cart.empty": "Je winkelwagen is leeg.",
    "cart.empty.hint": "Voeg duurzame producten toe vanaf de marktplaats.",
    "cart.subtotal": "Subtotaal",
    "cart.checkout": "Afrekenen — plant meer goeds",
    "cart.continue": "Verder winkelen",

    "checkout.title": "Afrekenen",
    "checkout.summary": "Besteloverzicht",
    "checkout.subtotal": "Subtotaal",
    "checkout.total": "Totaal",
    "checkout.shipping": "Verzendgegevens",
    "checkout.payment": "Betaling",
    "checkout.payment.hint": "Dit is een demo. Er wordt geen echte betaling verwerkt.",
    "checkout.place": "Bestelling plaatsen — Plant meer goeds",
    "checkout.processing": "Bezig met verwerken...",
    "checkout.trees.title": "Bomen planten",
    "checkout.trees.desc": "Doneer om bomen te planten. Elke boom compenseert ~{kg} kg CO₂.",
    "checkout.trees.impact": "Je plant {count} boom{plural} (+£{cost}) — compenseert ~{co2} kg CO₂ 🌍",
    "checkout.roundup.5": "Afronden +£5",
    "checkout.roundup.10": "Afronden +£10",

    "confirmation.title": "Bestelling geplaatst!",
    "confirmation.subtitle": "Bedankt dat je duurzame merken steunt.",
    "confirmation.order": "Bestelnummer",
    "confirmation.delivery": "Geschatte levering",
    "confirmation.trees": "Je hebt {count} boom{plural} geplant (+£{cost}) — bedankt!",
    "confirmation.continue": "Verder winkelen",
    "confirmation.dashboard": "Naar je dashboard",

    "dashboard.trees.title": "Geplante bomen",
    "dashboard.trees.subtitle": "Van je checkout-donaties dit jaar.",
    "dashboard.trees.impact": "+{co2} kg CO₂ gecompenseerd • {forests} bossen gesteund",
    "dashboard.trees.hint": "Elke boom die je plant helpt ecosystemen te herstellen.",
  },
};

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>("en");

  // Load saved language preference (selection is remembered; UI stays English until ready)
  useEffect(() => {
    const saved = localStorage.getItem("forest-buddies-lang") as Language | null;
    if (saved && SUPPORTED_LANGUAGES.some((l) => l.code === saved)) {
      setLangState(saved);
    }
  }, []);

  const setLang = useCallback((newLang: Language) => {
    setLangState(newLang);
    localStorage.setItem("forest-buddies-lang", newLang);
  }, []);

  const isLangReady = isLanguageReady(lang);

  // Always serve English copy until a locale is fully ready — avoids half-translated UI
  const t = useCallback(
    (key: string): string => {
      const dict = isLanguageReady(lang) ? translations[lang] : translations.en;
      return dict[key] ?? translations.en[key] ?? key;
    },
    [lang]
  );

  const value = useMemo(
    () => ({ lang, setLang, t, isLangReady }),
    [lang, setLang, t, isLangReady]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return context;
}
