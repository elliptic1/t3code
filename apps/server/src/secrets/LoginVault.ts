// Site logins kept in OpenKeylet's encrypted vault on this machine, shared with its other clients.
// Values go to it over stdin and come back on a private pipe: never in arguments, files or logs.
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

export interface SiteLogin {
  readonly username: string;
  readonly password: string;
}

export class LoginVaultError extends Schema.TaggedError<LoginVaultError>()("LoginVaultError", {
  /** Carries no cause: a process error can hold the command's input. */
  step: Schema.Literals(["list", "read", "save"]),
}) {
  override get message(): string {
    return `Could not ${this.step} logins in the vault.`;
  }
}

export class LoginVault extends Context.Service<
  LoginVault,
  {
    readonly available: Effect.Effect<boolean>;
    /** The newest login saved for exactly this origin. */
    readonly find: (origin: string) => Effect.Effect<Option.Option<SiteLogin>, LoginVaultError>;
    /** The code an authenticator app would show now, if the vault holds its secret for this login. */
    readonly code: (
      origin: string,
      username: string,
    ) => Effect.Effect<Option.Option<string>, LoginVaultError>;
    /** Saves a login, replacing the one this origin already has for the same username. */
    readonly save: (origin: string, login: SiteLogin) => Effect.Effect<void, LoginVaultError>;
  }
>()("t3/secrets/LoginVault") {}

const VaultItems = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      id: Schema.String,
      itemType: Schema.String,
      enabled: Schema.Boolean,
      updatedAt: Schema.String,
      loginUris: Schema.optional(Schema.Array(Schema.Struct({ uri: Schema.String }))),
      modules: Schema.optional(
        Schema.Array(
          Schema.Struct({ kind: Schema.String, configured: Schema.optional(Schema.Boolean) }),
        ),
      ),
    }),
  ),
);
const decodeItems = Schema.decodeUnknownEffect(VaultItems);
const decodeAdded = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ id: Schema.String, itemType: Schema.String })),
);
const VAULT_ITEM_ID = /^[0-9a-f-]{36}$/;
const TIMEOUT = "10 seconds";

const hasCode = (item: (typeof VaultItems)["Type"][number]) =>
  item.modules?.some(({ kind, configured }) => kind === "totp" && configured === true) === true;

const originOf = (uri: string) => {
  try {
    return new URL(uri).origin;
  } catch {
    return undefined;
  }
};

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const environment = yield* HostProcess.Environment;

  // Looked up each time, so installing OpenKeylet needs no restart. An app opened from the Dock
  // has a short PATH, hence the installers' own locations.
  const binary = Effect.gen(function* () {
    const home = yield* HostProcess.HomeDirectory;
    const candidates = [
      ...(environment.PATH ?? "")
        .split(":")
        .filter((directory) => path.isAbsolute(directory))
        .map((directory) => path.join(directory, "openkeylet")),
      path.join(home, ".local/bin/openkeylet"),
      path.join(home, ".local/share/openkeylet/openkeylet"),
      "/Applications/OpenKeylet.app/Contents/MacOS/openkeylet",
    ];
    for (const candidate of candidates) {
      if (yield* fileSystem.exists(candidate).pipe(Effect.orElseSucceed(() => false)))
        return Option.some(candidate);
    }
    return Option.none<string>();
  });

  /** Runs OpenKeylet and returns its stdout, or what the command wrote to its private pipe. */
  const run = Effect.fn("LoginVault.run")(function* (
    step: LoginVaultError["step"],
    args: ReadonlyArray<string>,
    options: { readonly stdin?: string; readonly privatePipe?: boolean } = {},
  ) {
    const failed = new LoginVaultError({ step });
    const command = yield* binary;
    if (Option.isNone(command)) return yield* failed;
    return yield* Effect.gen(function* () {
      const child = yield* spawner.spawn(
        ChildProcess.make(command.value, args, {
          stdin: Stream.encodeText(Stream.make(options.stdin ?? "")),
          stderr: "ignore",
          ...(options.privatePipe ? { additionalFds: { fd3: { type: "output" } } } : {}),
        }),
      );
      const [stdout, piped, code] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(child.stdout)),
          options.privatePipe
            ? Stream.mkString(Stream.decodeText(child.getOutputFd(3)))
            : Effect.succeed(""),
          child.exitCode,
        ],
        { concurrency: "unbounded" },
      );
      if (Number(code) !== 0) return yield* failed;
      return options.privatePipe ? piped : stdout;
    }).pipe(
      Effect.scoped,
      Effect.timeout(TIMEOUT),
      Effect.mapError(() => failed),
    );
  });

  const itemsFor = Effect.fn("LoginVault.itemsFor")(function* (origin: string) {
    const items = yield* run("list", ["vault", "list"]).pipe(
      Effect.flatMap(decodeItems),
      Effect.tapError((error) =>
        Effect.logWarning("Could not list saved logins", { errorTag: error._tag }),
      ),
      Effect.mapError(() => new LoginVaultError({ step: "list" })),
    );
    return items
      .filter(
        (item) =>
          item.itemType === "login" &&
          item.enabled &&
          VAULT_ITEM_ID.test(item.id) &&
          item.loginUris?.some(({ uri }) => originOf(uri) === origin) === true,
      )
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  });

  // OpenKeylet hides values it injects from the command's output, but not from an extra pipe.
  const read = Effect.fn("LoginVault.read")(function* (
    id: string,
    secret: "password" | "totp" = "password",
  ) {
    const failed = new LoginVaultError({ step: "read" });
    // The template only names the item. Linux cannot reopen a child's stdin socket as a file.
    const template = yield* fileSystem
      .makeTempFileScoped({ prefix: "t3code-login-" })
      .pipe(Effect.mapError(() => failed));
    yield* fileSystem
      .writeFileString(
        template,
        `T3_LOGIN_USERNAME={{openkeylet:${id}/username}}\nT3_LOGIN_PASSWORD={{openkeylet:${id}/${secret}}}\n`,
      )
      .pipe(Effect.mapError(() => failed));
    const answer = yield* run(
      "read",
      [
        "run",
        "--env-file",
        template,
        "--",
        "/bin/sh",
        "-c",
        `printf '%s\\0%s' "$T3_LOGIN_USERNAME" "$T3_LOGIN_PASSWORD" >&3`,
      ],
      { privatePipe: true },
    );
    const [username, password, ...rest] = answer.split("\0");
    if (!username || !password || rest.length > 0) return yield* failed;
    return { username, password } satisfies SiteLogin;
  }, Effect.scoped);

  return LoginVault.of({
    available: binary.pipe(Effect.map(Option.isSome)),
    find: Effect.fn("LoginVault.find")(function* (origin) {
      if (Option.isNone(yield* binary)) return Option.none();
      const [newest] = yield* itemsFor(origin);
      return newest === undefined ? Option.none() : Option.some(yield* read(newest.id));
    }),
    code: Effect.fn("LoginVault.code")(function* (origin, username) {
      if (Option.isNone(yield* binary)) return Option.none();
      for (const item of (yield* itemsFor(origin)).filter(hasCode)) {
        const answer = yield* read(item.id, "totp");
        if (answer.username === username && /^\d{6,8}$/.test(answer.password))
          return Option.some(answer.password);
      }
      return Option.none();
    }),
    save: Effect.fn("LoginVault.save")(function* (origin, login) {
      const failed = new LoginVaultError({ step: "save" });
      // OpenKeylet reads a login as three lines.
      if (/[\r\n]/.test(login.username + login.password)) return yield* failed;
      const older = yield* itemsFor(origin);
      const added = yield* run("save", ["add", "--stdin", "--name", new URL(origin).host], {
        stdin: `${origin}/\n${login.username}\n${login.password}\n`,
      }).pipe(
        Effect.flatMap(decodeAdded),
        Effect.mapError(() => failed),
      );
      if (!VAULT_ITEM_ID.test(added.id)) return yield* failed;
      // `add` guesses what it was given, so a login counts as saved only once it reads back.
      const stored = yield* read(added.id).pipe(Effect.option);
      if (
        Option.isNone(stored) ||
        stored.value.username !== login.username ||
        stored.value.password !== login.password
      ) {
        yield* run("save", ["vault", "trash", added.id]).pipe(Effect.ignore);
        return yield* failed;
      }
      // An older item can hold the only copy of the authenticator secret, so that one stays.
      for (const item of older.filter((candidate) => !hasCode(candidate))) {
        const previous = yield* read(item.id).pipe(Effect.option);
        if (Option.isSome(previous) && previous.value.username === login.username)
          yield* run("save", ["vault", "trash", item.id]).pipe(Effect.ignore({ log: true }));
      }
    }),
  });
});

export const layer = Layer.effect(LoginVault, make);
