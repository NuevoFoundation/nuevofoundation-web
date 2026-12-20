import * as React from "react";
import { useLocation } from "react-router-dom";
import {
  initializeAnalytics,
  normalizePath,
  setAnalyticsPage,
  trackPageView
} from "../../../helpers/Analytics";

// Blog posts send their own page view once the article title has loaded.
const BLOG_POST_PATH = /^\/blog\/post\/[^/]+\/?$/;

export const RouteAnalytics: React.FC = () => {
  const { pathname, search } = useLocation();
  const lastTrackedPath = React.useRef<string>();

  React.useEffect(() => {
    initializeAnalytics();
  }, []);

  React.useEffect(() => {
    const path = normalizePath(pathname);
    // A query-only change (for example an in-page anchor link) is the same page.
    if (path === lastTrackedPath.current || BLOG_POST_PATH.test(pathname)) {
      setAnalyticsPage(pathname, search);
    } else {
      trackPageView(pathname, search);
    }
    lastTrackedPath.current = path;
  }, [pathname, search]);

  return null;
};
