import {
  createServerRequestSchema,
  type ServerDetail,
  type ServerTemplate
} from "@discord-clone/shared";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { ModalDialog } from "./MembershipDialog";
import { createServer } from "./server.api";
import { serverInitial } from "./server.ui";

const templates: Array<{ key: ServerTemplate; name: string; description: string; icon: string }> = [
  { key: "GAMING", name: "Gaming", description: "Trò chuyện, chia đội và chia sẻ clip", icon: "🎮" },
  { key: "FRIENDS", name: "Friends", description: "Một nơi nhỏ để bạn bè gặp nhau", icon: "🎉" },
  { key: "STUDY_GROUP", name: "Study Group", description: "Hỏi đáp, tài liệu và phòng học", icon: "📚" },
  { key: "COMMUNITY", name: "Community", description: "Quy tắc, thông báo và giới thiệu", icon: "🌐" },
  { key: "CREATOR", name: "Creator", description: "Thông báo và nhận phản hồi", icon: "🎨" },
  { key: "CREATE_MY_OWN", name: "Create My Own", description: "Bắt đầu với bố cục tối giản", icon: "✨" }
];

interface CreateServerWizardProps {
  token: string;
  onClose: () => void;
  onCreated: (server: ServerDetail) => void;
}

export default function CreateServerWizard({ token, onClose, onCreated }: CreateServerWizardProps) {
  const [step, setStep] = useState(1);
  const [templateKey, setTemplateKey] = useState<ServerTemplate | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const nameField = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    (step === 2 ? nameField.current : title.current)?.focus();
  }, [step]);

  const normalized = name.trim();
  const validName = normalized.length >= 2 && normalized.length <= 100;

  async function handleCreate() {
    if (!templateKey) return;
    const parsed = createServerRequestSchema.safeParse({ templateKey, name });
    if (!parsed.success) {
      setError("Tên server phải có từ 2 đến 100 ký tự.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const response = await createServer(token, parsed.data);
      onCreated(response.server);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Không thể tạo server");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalDialog labelledBy={titleId} busy={submitting} onClose={onClose}
      className="m-auto w-[calc(100%_-_2rem)] max-w-xl overflow-hidden rounded-2xl bg-[#313338] text-white shadow-2xl backdrop:bg-black/70">
      <div className="flex max-h-[calc(100dvh_-_2rem)] flex-col">
        <div className="shrink-0 border-b border-[#3f4147] px-6 py-5 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#b5bac1]">Bước {step} / 3</p>
          <h2 id={titleId} ref={title} tabIndex={-1} data-dialog-focus className="mt-2 text-2xl font-bold">
            {step === 1 ? "Chọn mẫu server" : step === 2 ? "Đặt tên server" : "Xem trước và tạo"}
          </h2>
        </div>

        <div className="min-h-0 max-h-[65dvh] overflow-y-auto p-4 sm:p-6">
          {step === 1 && (
            <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2">
              <legend className="sr-only">Mẫu server</legend>
              {templates.map((template) => (
                <label
                  key={template.key}
                  className={`relative cursor-pointer rounded-xl border p-4 text-left transition focus-within:ring-2 focus-within:ring-[#949ba4] ${
                    templateKey === template.key
                      ? "border-[#5865f2] bg-[#5865f2]/15"
                      : "border-[#4e5058] bg-[#2b2d31] hover:border-[#949ba4]"
                  }`}
                >
                  <input type="radio" name={titleId} value={template.key} checked={templateKey === template.key}
                    onChange={() => setTemplateKey(template.key)} aria-label={template.name}
                    aria-describedby={`${titleId}-${template.key}`} className="sr-only" />
                  <span className="text-3xl" aria-hidden="true">{template.icon}</span>
                  {templateKey === template.key && (
                    <span aria-hidden="true" className="absolute top-4 right-4 text-sm font-semibold">✓ Đã chọn</span>
                  )}
                  <span className="mt-3 block font-bold">{template.name}</span>
                  <span id={`${titleId}-${template.key}`} className="mt-1 block text-sm text-[#b5bac1]">{template.description}</span>
                </label>
              ))}
            </fieldset>
          )}

          {step === 2 && (
            <div className="flex flex-col items-center gap-6 py-4">
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-[#5865f2] text-4xl font-bold shadow-lg">
                {serverInitial(name)}
              </div>
              <label className="w-full text-xs font-bold uppercase tracking-wide text-[#b5bac1]">
                Tên server
                <input
                  ref={nameField}
                  value={name}
                  maxLength={100}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="My Server"
                  className="mt-2 w-full rounded-lg bg-[#1e1f22] px-4 py-3 text-base font-normal normal-case text-white outline-none ring-[#5865f2] focus:ring-2"
                />
              </label>
              <p className="w-full text-sm text-[#949ba4]">Avatar mặc định được tạo từ chữ cái đầu của tên server.</p>
            </div>
          )}

          {step === 3 && templateKey && (
            <div className="flex flex-col items-center gap-5 py-5 text-center">
              <div className="flex h-24 w-24 items-center justify-center rounded-3xl bg-[#5865f2] text-4xl font-bold shadow-lg">
                {serverInitial(name)}
              </div>
              <div>
                <h3 className="text-2xl font-bold wrap-anywhere">{normalized}</h3>
                <p className="mt-2 text-[#b5bac1]">{templates.find((template) => template.key === templateKey)?.name}</p>
              </div>
              <div className="w-full rounded-xl bg-[#2b2d31] p-4 text-left text-sm text-[#b5bac1]">
                Server sẽ được tạo với Text Channels, Voice Channels và các kênh mặc định của template.
              </div>
            </div>
          )}

          {error && <p role="alert" className="mt-4 rounded-lg bg-red-500/15 px-4 py-3 text-sm text-red-300">{error}</p>}
        </div>

        <div className="flex shrink-0 items-center justify-between bg-[#2b2d31] px-6 py-4">
          <button type="button" onClick={step === 1 ? onClose : () => setStep(step - 1)} className="text-sm font-semibold text-[#b5bac1] hover:text-white">
            {step === 1 ? "Hủy" : "Quay lại"}
          </button>
          {step < 3 ? (
            <button
              type="button"
              disabled={(step === 1 && !templateKey) || (step === 2 && !validName)}
              onClick={() => setStep(step + 1)}
              className="rounded-md bg-[#5865f2] px-5 py-2.5 font-semibold hover:bg-[#4752c4] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Tiếp tục
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={handleCreate}
              className="rounded-md bg-[#5865f2] px-5 py-2.5 font-semibold hover:bg-[#4752c4] disabled:opacity-50"
            >
              {submitting ? "Đang tạo..." : "Tạo server"}
            </button>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
