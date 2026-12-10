/// <reference types="vite/client" />
import { HeadContent, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import css from "../styles.css?url";

/**
 * A page left open across a release asks for script files the new release no longer has.
 * Reload once to pick up the new release; the time stamp stops a reload loop.
 */
const RELOAD_ONCE = `(function(){var k="smqr-reloaded";function go(){try{var t=+sessionStorage.getItem(k)||0;if(Date.now()-t<30000)return;sessionStorage.setItem(k,String(Date.now()))}catch(e){return}location.reload()}
addEventListener("vite:preloadError",function(e){e.preventDefault();go()});
addEventListener("error",function(e){var t=e.target;if(t&&t.tagName==="SCRIPT"&&/\\/assets\\//.test(t.src||""))go()},true);
addEventListener("unhandledrejection",function(e){var m=String(e.reason&&e.reason.message||"");if(/dynamically imported module|Importing a module script failed|error loading dynamically/i.test(m))go()})})();`;

export const Route = createRootRoute({
  head: () => ({
    meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, { title: "SmartMediaQR" }, { name: "robots", content: "noindex" }],
    links: [{ rel: "stylesheet", href: css }],
  }),
  component: () => (
    <html lang="en">
      <head><HeadContent /></head>
      <body className="min-h-screen bg-neutral-950 text-neutral-100 antialiased">
        <Outlet />
        <script dangerouslySetInnerHTML={{ __html: RELOAD_ONCE }} />
        <Scripts />
      </body>
    </html>
  ),
});
