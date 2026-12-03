import { useId, useState, type SyntheticEvent } from "react";

function validationMessage(input: HTMLInputElement) {
  const { validity, minLength, maxLength } = input;
  if (validity.valueMissing) return "Vui lòng điền trường này.";
  if (validity.typeMismatch) return "Vui lòng nhập địa chỉ email hợp lệ.";
  if (validity.patternMismatch) return "Tên người dùng chỉ được chứa chữ cái, chữ số và dấu gạch dưới.";
  if (validity.tooShort) return `Vui lòng nhập ít nhất ${minLength} ký tự.`;
  if (validity.tooLong) return `Vui lòng nhập tối đa ${maxLength} ký tự.`;
  return input.validationMessage;
}

export function useAuthFormFeedback(requestError: string) {
  const feedbackId = useId();
  const [invalidField, setInvalidField] = useState<{ name: string; message: string }>();

  function reportInvalidField(event: SyntheticEvent<HTMLFormElement>) {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const error = { name: input.name, message: validationMessage(input) };
    // The browser focuses the first invalid input when a submit attempt fails.
    setInvalidField((current) => current ?? error);
  }

  function clearEditedField(event: SyntheticEvent<HTMLFormElement>) {
    if (!(event.target instanceof HTMLInputElement)) return;
    const { name } = event.target;
    setInvalidField((current) => current?.name === name ? undefined : current);
  }

  function fieldFeedback(name: string) {
    const invalid = invalidField?.name === name;
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby": invalid || (!invalidField && requestError) ? feedbackId : undefined
    };
  }

  return {
    feedbackId,
    message: invalidField?.message ?? requestError,
    reportInvalidField,
    clearEditedField,
    reset: () => setInvalidField(undefined),
    fieldFeedback
  };
}
