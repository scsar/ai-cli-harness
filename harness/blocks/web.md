### Web (web block)
- Never put secrets in client-side code or browser-exposed variables (`VITE_`, `NEXT_PUBLIC_`, `REACT_APP_`, `NUXT_PUBLIC_`); everything bundled is readable by every visitor.
- Before a migration, seed or destructive SQL, print which database the connection points to (host and name). Never edit an applied migration; add a new one. Rehearse schema changes on populated local data.
- After a change, check the running app in a browser or with HTTP requests: status, response shape, console errors, and the affected states (empty, error, narrow screen).

