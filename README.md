# desk

desk is a personal workflow designed for preserving human understanding first and project management when working with AI agents.

## Run

```sh
bin/build                        # install the packages and build the app (apps/web/dist)
node apps/server/src/main.ts     # start desk on 127.0.0.1:8790
```

On this machine desk runs as the user service `desk.service`: `bin/build && systemctl --user restart desk`.
