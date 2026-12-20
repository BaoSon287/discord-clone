// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import LoginPage from "./LoginPage";
import RegisterPage from "./RegisterPage";
import { login } from "./auth.api";

vi.mock("./auth.api");

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it.each([
  { Page: LoginPage, fields: [["Email", "username"], ["Mật khẩu", "current-password"]] },
  { Page: RegisterPage, fields: [["Tên người dùng", "username"], ["Email", "email"], ["Mật khẩu", "new-password"]] }
])("labels every field and associates the native validation message ($Page.name)", ({ Page, fields }) => {
  render(<MemoryRouter><Page /></MemoryRouter>);

  for (const [label, autocomplete] of fields) {
    const field = screen.getByLabelText<HTMLInputElement>(label, { exact: true, selector: "input" });
    expect(field.autocomplete).toBe(autocomplete);
    expect(field.labels?.length).toBe(1);
  }

  const email = screen.getByLabelText<HTMLInputElement>(/^email$/i);
  fireEvent.invalid(email);
  const feedback = screen.getByRole("alert");
  expect(feedback.textContent).toBe("Vui lòng điền trường này.");
  expect(email.getAttribute("aria-describedby")).toBe(feedback.id);
  expect(email.getAttribute("aria-invalid")).toBe("true");

  fireEvent.change(email, { target: { value: "demo@example.test" } });
  expect(email.hasAttribute("aria-invalid")).toBe(false);
  expect(feedback.textContent).toBe("");
});

it("announces and describes a login error without marking both fields invalid", async () => {
  vi.mocked(login).mockRejectedValue(new Error("Không thể đăng nhập"));
  render(<MemoryRouter><LoginPage /></MemoryRouter>);
  const email = screen.getByLabelText(/^email$/i);
  const password = screen.getByLabelText("Mật khẩu");
  fireEvent.change(email, { target: { value: "demo@example.test" } });
  fireEvent.change(password, { target: { value: "example-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));

  const error = await screen.findByText("Không thể đăng nhập");
  expect(error.getAttribute("role")).toBe("alert");
  expect(email.getAttribute("aria-describedby")).toBe(error.id);
  expect(password.getAttribute("aria-describedby")).toBe(error.id);
  expect(email.hasAttribute("aria-invalid")).toBe(false);
});

it.each([LoginPage, RegisterPage])("toggles password visibility without changing the password (%s)", (Page) => {
  render(<MemoryRouter><Page /></MemoryRouter>);
  const password = screen.getByLabelText<HTMLInputElement>("Mật khẩu", { selector: "input" });
  fireEvent.change(password, { target: { value: "example-password" } });
  expect(password.type).toBe("password");
  fireEvent.click(screen.getByRole("button", { name: "Hiện mật khẩu" }));
  expect(password.type).toBe("text");
  expect(password.value).toBe("example-password");
  fireEvent.click(screen.getByRole("button", { name: "Ẩn mật khẩu" }));
  expect(password.type).toBe("password");
  expect(password.value).toBe("example-password");
});
