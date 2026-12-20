import { Const } from "../Const";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/;

// Only these pages are reported by path. Any other page (for example member
// pages with personal IDs) is reported as OTHER_PATH and gets no page view.
const PUBLIC_PATH_PATTERNS = [
  /^\/$/,
  /^\/what-we-do$/,
  /^\/get-involved$/,
  /^\/support-us$/,
  /^\/blog$/,
  /^\/blog\/post\/[1-9]\d*$/,
  /^\/about-us$/,
  /^\/contact$/,
  /^\/coming-soon$/
];
const OTHER_PATH = "/other";

// Campaign tags are kept so GA4 can credit newsletters, social posts and ads.
// All other query parameters are dropped.
const CAMPAIGN_PARAMETERS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid"
];

let activeMeasurementId: string | undefined;

interface AnalyticsPage {
  path: string;
  location: string;
  referrer: string;
}

// The page GA4 is reporting on now, with the referrer it was reached from.
let currentPage: AnalyticsPage | undefined;

// GA4 would otherwise send document.referrer as is. Our own pages are cleaned
// like page_location; other sites are reduced to their origin.
const cleanReferrer = (): string => {
  if (!document.referrer) {
    return "";
  }
  try {
    const referrer = new URL(document.referrer);
    return referrer.origin === window.location.origin
      ? analyticsPageLocation(referrer.pathname, referrer.search)
      : `${referrer.origin}/`;
  } catch {
    return "";
  }
};

// A new path gets the previous page as its referrer, like a normal page load.
// A query-only change stays the same page and keeps its referrer.
const updateCurrentPage = (pathname: string, search: string): AnalyticsPage => {
  const path = normalizePath(pathname);
  const location = analyticsPageLocation(pathname, search);
  if (!currentPage) {
    currentPage = { path, location, referrer: cleanReferrer() };
  } else if (currentPage.path !== path) {
    currentPage = { path, location, referrer: currentPage.location };
  } else {
    currentPage = { ...currentPage, location };
  }
  return currentPage;
};

const tagSettings = (page: AnalyticsPage, pageTitle?: string) => ({
  send_page_view: false,
  allow_google_signals: false,
  allow_ad_personalization_signals: false,
  page_location: page.location,
  page_referrer: page.referrer,
  ...(pageTitle ? { page_title: pageTitle } : {})
});
// Matches React Router, which ignores case and trailing slashes.
export const normalizePath = (pathname: string): string =>
  pathname.toLowerCase().replace(/\/+$/, "") || "/";

export function isPublicPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return PUBLIC_PATH_PATTERNS.some(pattern => pattern.test(path));
}

export function analyticsPageLocation(pathname: string, search = ""): string {
  const path = isPublicPath(pathname) ? normalizePath(pathname) : OTHER_PATH;
  const query = new URLSearchParams(search);
  const kept = new URLSearchParams();
  CAMPAIGN_PARAMETERS.forEach(name => {
    const value = query.get(name);
    if (value) {
      kept.set(name, value);
    }
  });
  const keptQuery = kept.toString();
  return `${window.location.origin}${path}${keptQuery ? `?${keptQuery}` : ""}`;
}

// Loads Google Analytics 4 for GA4 ("G-") IDs only. Page views are sent by
// trackPageView, so the automatic page view is turned off.
export function initializeAnalytics(
  measurementId: string | undefined = Const.GoogleAnalyticsTrackingId
): boolean {
  const id = measurementId?.trim();
  if (activeMeasurementId || !id || !MEASUREMENT_ID_PATTERN.test(id) || window.gtag) {
    return false;
  }

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // gtag.js expects the arguments object itself, not an array copy.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  };
  window.gtag("js", new Date());
  window.gtag(
    "config",
    id,
    tagSettings(updateCurrentPage(window.location.pathname, window.location.search))
  );

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);
  activeMeasurementId = id;
  return true;
}

// Updates the cleaned page URL that GA4 attaches to every later event on this
// page, including automatic events such as engagement time.
export function setAnalyticsPage(pathname: string, search = ""): boolean {
  if (!activeMeasurementId || !window.gtag) {
    return false;
  }
  const isPublic = isPublicPath(pathname);
  const pageTitle = isPublic ? document.title : "Nuevo Foundation";
  window.gtag(
    "config",
    activeMeasurementId,
    tagSettings(updateCurrentPage(pathname, search), pageTitle)
  );
  return isPublic;
}

// Sends one page view for a public page. Returns false when nothing was sent.
export function trackPageView(pathname: string, search = ""): boolean {
  if (!setAnalyticsPage(pathname, search)) {
    return false;
  }
  window.gtag!("event", "page_view", {
    send_to: activeMeasurementId,
    page_location: currentPage!.location,
    page_referrer: currentPage!.referrer,
    page_title: document.title
  });
  return true;
}

export function resetAnalyticsForTests(): void {
  activeMeasurementId = undefined;
  currentPage = undefined;
  delete window.gtag;
  delete window.dataLayer;
}
