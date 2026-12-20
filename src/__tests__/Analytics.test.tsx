import * as React from "react";
import { render } from "@testing-library/react";
import {
  analyticsPageLocation,
  initializeAnalytics,
  resetAnalyticsForTests,
  setAnalyticsPage,
  trackPageView
} from "../helpers/Analytics";
import { RouteAnalytics } from "../components/static/common/RouteAnalytics";

let mockLocation = { pathname: "/", search: "" };

jest.mock("../Const", () => ({ Const: { GoogleAnalyticsTrackingId: "G-TEST123" } }));
jest.mock("react-router-dom", () => ({
  useLocation: () => mockLocation
}));

const origin = window.location.origin;

const gaScripts = () =>
  Array.from(document.head.querySelectorAll("script")).filter(script =>
    script.src.startsWith("https://www.googletagmanager.com/gtag/js")
  );

const dataLayerCalls = () =>
  ((window.dataLayer || []) as IArguments[]).map(args => Array.from(args));

const pageViews = () =>
  dataLayerCalls()
    .filter(call => call[0] === "event" && call[1] === "page_view")
    .map(call => (call[2] as { page_location: string }).page_location.replace(origin, ""));

// Every "config" call sets the page URL GA4 attaches to later automatic events.
const pageLocations = () =>
  dataLayerCalls()
    .filter(call => call[0] === "config")
    .map(call => (call[2] as { page_location: string }).page_location.replace(origin, ""));

afterEach(() => {
  mockLocation = { pathname: "/", search: "" };
  resetAnalyticsForTests();
  gaScripts().forEach(script => script.remove());
});

describe("initializeAnalytics", () => {
  it.each(["", "UA-144650288-1", "G-bad id"])("does not load analytics for %p", measurementId => {
    expect(initializeAnalytics(measurementId)).toBe(false);
    expect(window.gtag).toBeUndefined();
    expect(gaScripts()).toHaveLength(0);
    expect(trackPageView("/")).toBe(false);
  });

  it("loads GA4 once with automatic page views, Google signals and ad personalization off", () => {
    expect(initializeAnalytics(" G-ABC123 ")).toBe(true);
    expect(initializeAnalytics("G-ABC123")).toBe(false);

    const scripts = gaScripts();
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe("https://www.googletagmanager.com/gtag/js?id=G-ABC123");
    expect(dataLayerCalls()[1]).toEqual([
      "config",
      "G-ABC123",
      {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        page_location: `${origin}/`,
        page_referrer: ""
      }
    ]);
  });
});

describe("analyticsPageLocation", () => {
  it("keeps campaign tags, drops other query parameters and hides non-public paths", () => {
    expect(analyticsPageLocation("/", "?utm_source=news&email=a@b.org&gclid=x1")).toBe(
      `${origin}/?utm_source=news&gclid=x1`
    );
    expect(analyticsPageLocation("/about-us/", "?ref=abc")).toBe(`${origin}/about-us`);
    expect(analyticsPageLocation("/blog/post/1841")).toBe(`${origin}/blog/post/1841`);
    expect(analyticsPageLocation("/members/42", "?utm_medium=email")).toBe(
      `${origin}/other?utm_medium=email`
    );
    expect(analyticsPageLocation("/virtual-sessions/9")).toBe(`${origin}/other`);
  });
});

describe("page referrer", () => {
  const setReferrer = (value: string) =>
    Object.defineProperty(document, "referrer", { value, configurable: true });

  afterEach(() => setReferrer(""));

  it.each([
    [`${origin}/members/5?email=a@b.org`, `${origin}/other`],
    [`${origin}/blog?utm_source=x&ref=y`, `${origin}/blog?utm_source=x`],
    ["https://news.example.org/story/123?id=9", "https://news.example.org/"]
  ])("reports %p as %p", (referrer, expected) => {
    setReferrer(referrer);
    initializeAnalytics("G-ABC123");
    trackPageView("/");

    const calls = dataLayerCalls();
    const config = calls.filter(call => call[0] === "config").pop()!;
    const view = calls.find(call => call[0] === "event")!;
    expect((config[2] as { page_referrer: string }).page_referrer).toBe(expected);
    expect((view[2] as { page_referrer: string }).page_referrer).toBe(expected);
  });
});

describe("in-app referrer", () => {
  it("uses the previous page as the referrer and keeps it for query-only changes", () => {
    initializeAnalytics("G-ABC123");
    trackPageView("/");
    trackPageView("/about-us");
    setAnalyticsPage("/about-us", "?utm_source=x");
    trackPageView("/members/5");
    trackPageView("/contact");

    const calls = dataLayerCalls();
    const viewReferrers = calls
      .filter(call => call[0] === "event")
      .map(call => (call[2] as { page_referrer: string }).page_referrer.replace(origin, ""));
    const configReferrers = calls
      .filter(call => call[0] === "config")
      .map(call => (call[2] as { page_referrer: string }).page_referrer.replace(origin, ""));
    expect(viewReferrers).toEqual(["", "/", "/other"]);
    expect(configReferrers).toEqual(["", "", "/", "/", "/about-us?utm_source=x", "/other"]);
  });
});

describe("trackPageView", () => {
  it("sends public pages and only updates the hidden location for other pages", () => {
    initializeAnalytics("G-ABC123");

    expect(trackPageView("/blog")).toBe(true);
    expect(trackPageView("/members/42")).toBe(false);

    expect(pageViews()).toEqual(["/blog"]);
    expect(pageLocations()).toEqual(["/", "/blog", "/other"]);
  });
});

describe("RouteAnalytics", () => {
  it("sends one page view per public page change and leaves blog posts to the article", () => {
    const { rerender } = render(<RouteAnalytics />);
    const visit = (pathname: string, search = "") => {
      mockLocation = { pathname, search };
      rerender(<RouteAnalytics />);
    };

    visit("/about-us");
    rerender(<RouteAnalytics />);
    visit("/");
    visit("/members/7");
    visit("/blog/post/1841", "?utm_campaign=fall");

    expect(pageViews()).toEqual(["/", "/about-us", "/"]);
    expect(pageLocations()).toEqual([
      "/",
      "/",
      "/about-us",
      "/",
      "/other",
      "/blog/post/1841?utm_campaign=fall"
    ]);
  });

  it("counts upper-case and extra-slash URLs once, like the router matches them", () => {
    const { rerender } = render(<RouteAnalytics />);
    const visit = (pathname: string) => {
      mockLocation = { pathname, search: "" };
      rerender(<RouteAnalytics />);
    };

    visit("/ABOUT-US");
    visit("/about-us//");
    visit("/Blog/Post/1841//");

    expect(pageViews()).toEqual(["/", "/about-us"]);
    expect(pageLocations()).toEqual(["/", "/", "/about-us", "/about-us", "/blog/post/1841"]);
  });

  it("does not count a second view when only the query changes on the same page", () => {
    mockLocation = { pathname: "/", search: "?utm_source=news" };
    const { rerender } = render(<RouteAnalytics />);
    mockLocation = { pathname: "/", search: "" };
    rerender(<RouteAnalytics />);

    expect(pageViews()).toEqual(["/?utm_source=news"]);
    expect(pageLocations()).toEqual(["/", "/?utm_source=news", "/"]);
  });
});