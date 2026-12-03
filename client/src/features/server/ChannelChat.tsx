import {
  messageBodySchema, type ChatClientEvents, type ChatServerEvents,
  type Message, type MessagePage, type SendMessage
} from "@discord-clone/shared";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL, ApiError, apiRequest } from "../../services/apiClient";

type ChatSocket = Socket<ChatServerEvents, ChatClientEvents>;
type Pending = { input: SendMessage; error?: string };
type Phase = "loading" | "ready" | "offline" | "error" | "revoked";
type Props = { token: string; serverId: string; channelId: string };
const ACK_TIMEOUT = 5000;
const RECONCILE_INTERVAL = 10_000;

function accessLost(failure: unknown) {
  return failure instanceof ApiError && [401, 403, 404].includes(failure.status);
}

function mergeMessages(current: Message[], incoming: Message[]) {
  const bySequence = new Map(current.map((message) => [message.sequence, message]));
  const ids = new Set(current.map(({ id }) => id));
  for (const message of incoming) {
    if (!ids.has(message.id) && !bySequence.has(message.sequence)) {
      bySequence.set(message.sequence, message);
      ids.add(message.id);
    }
  }
  return [...bySequence.values()].sort((left, right) => {
    const a = BigInt(left.sequence);
    const b = BigInt(right.sequence);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function history({ token, serverId, channelId }: Props, query: Record<string, string>, signal: AbortSignal) {
  return apiRequest<MessagePage>(`/api/servers/${serverId}/channels/${channelId}/messages?${new URLSearchParams(query)}`, {
    headers: { Authorization: `Bearer ${token}` }, signal
  });
}

export default function ChannelChat({ token, serverId, channelId }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState("");
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const followLatest = useRef(true);
  useLayoutEffect(() => {
    if (followLatest.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, pending]);

  const actions = useRef<{ send: (input: SendMessage) => void; retry: () => void; older: (before: string) => void }>(null);

  useEffect(() => {
    const route = { token, serverId, channelId };
    const channel = { serverId, channelId };
    const socket: ChatSocket = io(API_URL, { autoConnect: false, auth: { token } });
    let active = true;
    let revoked = false;
    let controller = new AbortController();
    let head: bigint | null = null;
    let target = 0n;
    let subscribed = false;
    let syncing = false;
    let olderLoading = false;
    let reconcileTimer: ReturnType<typeof setInterval> | undefined;
    const buffered = new Map<bigint, Message>();

    function stopReconciliation() {
      clearInterval(reconcileTimer);
      reconcileTimer = undefined;
    }

    function invalidate() {
      stopReconciliation();
      controller.abort();
      controller = new AbortController();
      subscribed = false;
      syncing = false;
      olderLoading = false;
      setLoadingOlder(false);
    }

    function revoke() {
      if (!active || revoked) return;
      revoked = true;
      invalidate();
      buffered.clear();
      setMessages([]);
      setPending([]);
      setDraft("");
      setOlderCursor(null);
      setError("");
      setPhase("revoked");
      socket.disconnect();
    }

    function report(failure: unknown) {
      if (accessLost(failure)) {
        revoke();
      } else {
        setError(failure instanceof Error ? failure.message : "Không thể tải tin nhắn.");
        setPhase("error");
      }
    }

    function accept(rows: Message[]) {
      if (!rows.length) return;
      setMessages((current) => mergeMessages(current, rows));
      const confirmed = new Set(rows.map((message) => `${message.author.id}:${message.clientMessageId}`));
      // An acknowledgement is authoritative for a local send. A broadcast with the same nonce from another author is not.
      if (ownId) setPending((current) => current.filter(({ input }) => !confirmed.has(`${ownId}:${input.clientMessageId}`)));
    }

    // The access token is used only by the server for authorization. Decode its subject locally to match outgoing UI rows.
    let ownId: string | undefined;
    try {
      const payload: { sub?: string } = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      ownId = payload.sub?.toLowerCase();
    } catch {
      // Handshake handles an invalid token.
    }

    function drain() {
      if (head === null) return;
      const next: Message[] = [];
      while (buffered.has(head + 1n)) {
        head += 1n;
        next.push(buffered.get(head)!);
        buffered.delete(head);
      }
      accept(next);
    }

    function observe(message: Message) {
      if (message.channelId !== channelId) return;
      const sequence = BigInt(message.sequence);
      if (head !== null && sequence <= head) {
        // An old acknowledgement can confirm a retry without expanding the loaded history.
        if (ownId === message.author.id) {
          setPending((current) => current.filter(({ input }) => input.clientMessageId !== message.clientMessageId));
        }
        return;
      }
      buffered.set(sequence, message);
      if (sequence > target) target = sequence;
    }

    async function sync(snapshot?: string, reconcile = false) {
      if (syncing || !subscribed || revoked) return;
      syncing = true;
      const signal = controller.signal;
      try {
        if (head === null) {
          if (snapshot === undefined) return;
          const bound = BigInt(snapshot);
          const page = await history(route, { through: snapshot }, signal);
          if (signal.aborted) return;
          const first = bound - BigInt(page.messages.length) + 1n;
          if ((bound > 0n && !page.messages.length)
            || page.messages.some((message, index) => BigInt(message.sequence) !== first + BigInt(index))) {
            throw new Error("Lịch sử tin nhắn chưa đồng bộ.");
          }
          head = bound;
          accept(page.messages);
          setOlderCursor(page.nextCursor);
          for (const sequence of buffered.keys()) if (sequence <= bound) buffered.delete(sequence);
        }
        drain();
        if (reconcile) {
          // Probe beyond the contiguous cursor even when the socket reported no gap.
          const page = await history(route, { after: head.toString() }, signal);
          if (signal.aborted) return;
          for (const message of page.messages) observe(message);
          drain();
        }
        while (head < target) {
          const through = target.toString();
          const previous: bigint = head;
          const page = await history(route, { after: head.toString(), through }, signal);
          if (signal.aborted) return;
          for (const message of page.messages) observe(message);
          drain();
          if (head === previous) throw new Error("Lịch sử tin nhắn chưa đồng bộ.");
        }
        setError("");
        setPhase("ready");
      } catch (failure) {
        if (!signal.aborted && (!reconcile || accessLost(failure))) report(failure);
      } finally {
        if (!signal.aborted) syncing = false;
      }
    }

    async function subscribe() {
      invalidate();
      setPhase("loading");
      const signal = controller.signal;
      try {
        const ack = await socket.timeout(ACK_TIMEOUT).emitWithAck("channel:subscribe", channel);
        if (signal.aborted) return;
        if (!ack.ok) {
          if (ack.error.code === "AUTH_REQUIRED" || ack.error.code === "CHANNEL_UNAVAILABLE") return revoke();
          throw new Error(ack.error.message);
        }
        const latest = BigInt(ack.data.latestSequence);
        if (latest > target) target = latest;
        subscribed = true;
        reconcileTimer = setInterval(() => {
          if (socket.connected && head !== null) void sync(undefined, true);
        }, RECONCILE_INTERVAL);
        await sync(ack.data.latestSequence);
      } catch (failure) {
        if (!signal.aborted) report(failure);
      }
    }

    socket.on("message:created", (message) => {
      if (!active || revoked) return;
      observe(message);
      void sync();
    });
    socket.on("channel:accessRevoked", (changed) => {
      if (changed.serverId === serverId && changed.channelId === channelId) revoke();
    });
    socket.on("connect", () => void subscribe());
    socket.on("disconnect", () => {
      if (!active || revoked) return;
      invalidate();
      if (!socket.active) revoke();
      else setPhase("offline");
    });
    socket.on("connect_error", (failure) => {
      if (!active || revoked) return;
      const code = (failure as Error & { data?: { code?: string } }).data?.code;
      if (code === "AUTH_REQUIRED") revoke();
      else setPhase("offline");
    });

    actions.current = {
      retry: () => {
        if (socket.connected) void subscribe();
        else socket.connect();
      },
      older: (before) => {
        if (!subscribed || olderLoading) return;
        olderLoading = true;
        setLoadingOlder(true);
        setError("");
        const signal = controller.signal;
        void history(route, { before }, signal)
          .then((page) => {
            if (signal.aborted) return;
            accept(page.messages);
            setOlderCursor(page.nextCursor);
          })
          .catch((failure) => {
            if (signal.aborted) return;
            if (accessLost(failure)) revoke();
            else setError("Không thể tải tin nhắn cũ. Vui lòng thử lại.");
          })
          .finally(() => {
            if (signal.aborted) return;
            olderLoading = false;
            setLoadingOlder(false);
          });
      },
      send: (input) => {
        if (!socket.connected || !subscribed || revoked) return;
        setPending((current) => [...current.filter((item) => item.input.clientMessageId !== input.clientMessageId), { input }]);
        const markError = (message: string) => {
          if (!active || revoked) return;
          setPending((current) => current.map((item) => item.input.clientMessageId === input.clientMessageId
            ? { input, error: message } : item));
        };
        void socket.timeout(ACK_TIMEOUT).emitWithAck("message:send", input)
          .then((ack) => {
            if (!active || revoked) return;
            if (!ack.ok) {
              if (ack.error.code === "AUTH_REQUIRED" || ack.error.code === "CHANNEL_UNAVAILABLE") revoke();
              else markError(ack.error.message);
              return;
            }
            setPending((current) => current.filter((item) => item.input.clientMessageId !== input.clientMessageId));
            observe(ack.data);
            void sync();
          })
          .catch(() => markError("Chưa xác nhận gửi. Bạn có thể thử lại."));
      }
    };
    socket.connect();

    return () => {
      active = false;
      stopReconciliation();
      controller.abort();
      actions.current = null;
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [token, serverId, channelId]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase !== "ready" || !messageBodySchema.safeParse(draft).success) return;
    followLatest.current = true;
    actions.current?.send({ serverId, channelId, clientMessageId: crypto.randomUUID(), body: draft });
    setDraft("");
  }

  return (
    <section aria-label="Tin nhắn" className="flex min-h-0 flex-1 flex-col gap-2 p-3 lg:gap-3 lg:p-5">
      <div className="max-h-[35%] shrink-0 space-y-2 overflow-y-auto empty:hidden">
        {phase === "loading" && <p role="status">Đang đồng bộ tin nhắn...</p>}
        {phase === "offline" && <p role="status">Mất kết nối. Đang kết nối lại...</p>}
        {phase === "revoked" && <p role="alert">Bạn không còn quyền truy cập kênh này.</p>}
        {error && <p role="alert">{error}</p>}
        {phase === "error" && <button type="button" className="block underline" onClick={() => actions.current?.retry()}>Thử đồng bộ lại</button>}
        {olderCursor && <button type="button" className="block underline disabled:opacity-50" disabled={phase !== "ready" || loadingOlder}
          onClick={() => {
            followLatest.current = false;
            actions.current?.older(olderCursor);
          }}>{loadingOlder ? "Đang tải..." : "Tải tin nhắn cũ"}</button>}
        {phase === "ready" && messages.length === 0 && <p className="text-[#b5bac1]">Kênh chưa có tin nhắn.</p>}
      </div>
      <ol ref={list} tabIndex={0} aria-label="Lịch sử tin nhắn" onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        followLatest.current = scrollHeight - scrollTop - clientHeight < 40;
      }} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#5865f2]">
        {messages.map((message) => <li key={message.id} className="flex gap-3">
          {message.author.avatarUrl ? <img src={message.author.avatarUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
            : <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5865f2]">{message.author.username[0]}</span>}
          <div className="min-w-0 wrap-anywhere"><strong>{message.author.username}</strong>{" "}
            <time dateTime={message.createdAt} className="text-sm text-[#b5bac1]">{new Date(message.createdAt).toLocaleString()}</time>
            <p className="whitespace-pre-wrap break-words">{message.body}</p>
          </div>
        </li>)}
        {pending.map(({ input, error: sendError }) => <li key={input.clientMessageId} className="min-w-0 wrap-anywhere text-[#b5bac1]">
          <p className="whitespace-pre-wrap break-words">{input.body}</p>
          {sendError ? <><p role="alert">{sendError}</p><button type="button" className="underline disabled:opacity-50"
            disabled={phase !== "ready"} onClick={() => actions.current?.send(input)}>Gửi lại</button></> : <p role="status">Đang gửi...</p>}
        </li>)}
      </ol>
      {phase !== "revoked" && <form onSubmit={submit} className="flex shrink-0 items-end gap-2 lg:gap-3">
        <textarea aria-label="Nội dung tin nhắn" value={draft} rows={2}
          onChange={(event) => setDraft([...event.target.value].slice(0, 2000).join(""))}
          className="min-w-0 flex-1 resize-none rounded bg-[#383a40] p-2 lg:p-3" />
        <button type="submit" disabled={phase !== "ready" || !messageBodySchema.safeParse(draft).success}
          className="min-h-11 shrink-0 rounded bg-[#5865f2] px-4 py-2 font-semibold disabled:opacity-50 lg:min-h-0">Gửi</button>
      </form>}
    </section>
  );
}
