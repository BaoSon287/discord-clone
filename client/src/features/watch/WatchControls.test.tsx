// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import WatchControls from "./WatchControls";

afterEach(cleanup);

function setup(overrides: Partial<Parameters<typeof WatchControls>[0]> = {}) {
  const props = {
    currentSeconds: 20, durationSeconds: 100, revision: 1, playing: true,
    busy: false, ready: true, volume: 70, fullscreen: false, fullscreenAvailable: true,
    onSeek: vi.fn(), onTogglePlayback: vi.fn(), onVolume: vi.fn(), onFullscreen: vi.fn(),
    ...overrides
  };
  const view = render(<WatchControls {...props} />);
  return { props, ...view, slider: screen.getByRole("slider", { name: "Thanh tua chung" }) };
}

it("previews dragging but emits exactly one shared SEEK on release", () => {
  const { slider, props, rerender } = setup();
  fireEvent.pointerDown(slider, { button: 0, pointerId: 1 });
  fireEvent.change(slider, { target: { value: "40" } });
  fireEvent.change(slider, { target: { value: "67.5" } });
  expect(props.onSeek).not.toHaveBeenCalled();
  rerender(<WatchControls {...props} currentSeconds={21} />);
  expect((slider as HTMLInputElement).value).toBe("67.5");
  fireEvent.pointerUp(slider, { pointerId: 1 });
  expect(props.onSeek).toHaveBeenCalledExactlyOnceWith(67500);
  fireEvent.lostPointerCapture(slider, { pointerId: 1 });
  fireEvent.blur(slider);
  expect(props.onSeek).toHaveBeenCalledTimes(1);
  rerender(<WatchControls {...props} busy />);
  expect((slider as HTMLInputElement).value).toBe("67.5");
  rerender(<WatchControls {...props} revision={2} currentSeconds={67.5} />);
  expect((slider as HTMLInputElement).value).toBe("67.5");
});

it("commits one keyboard gesture and does not seek on cancellation", () => {
  const { slider, props } = setup();
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  fireEvent.change(slider, { target: { value: "30" } });
  fireEvent.keyDown(slider, { key: "ArrowRight", repeat: true });
  fireEvent.change(slider, { target: { value: "34" } });
  expect(props.onSeek).not.toHaveBeenCalled();
  fireEvent.keyUp(slider, { key: "ArrowRight" });
  expect(props.onSeek).toHaveBeenCalledExactlyOnceWith(34000);
  fireEvent.pointerDown(slider, { button: 0, pointerId: 1 });
  fireEvent.change(slider, { target: { value: "50" } });
  fireEvent.pointerCancel(slider, { pointerId: 1 });
  fireEvent.pointerUp(slider, { pointerId: 1 });
  expect(props.onSeek).toHaveBeenCalledTimes(1);
});

it("supports an assistive-technology change and clamps skip buttons to the video bounds", () => {
  const { slider, props, rerender } = setup({ currentSeconds: 3 });
  fireEvent.change(slider, { target: { value: "15" } });
  fireEvent.click(screen.getByRole("button", { name: "Lùi 10 giây" }));
  rerender(<WatchControls {...props} currentSeconds={98} />);
  fireEvent.click(screen.getByRole("button", { name: "Tiến 10 giây" }));
  expect(props.onSeek).toHaveBeenNthCalledWith(1, 15000);
  expect(props.onSeek).toHaveBeenNthCalledWith(2, 0);
  expect(props.onSeek).toHaveBeenNthCalledWith(3, 100000);
});

it("keeps volume local and offers the shared play/pause and fullscreen controls", () => {
  const { props, rerender } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Tạm dừng chung" }));
  expect(props.onTogglePlayback).toHaveBeenCalledOnce();
  rerender(<WatchControls {...props} playing={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Phát chung" }));
  fireEvent.change(screen.getByRole("slider", { name: "Âm lượng video của bạn" }), { target: { value: "35" } });
  fireEvent.click(screen.getByRole("button", { name: "Tắt âm thanh video" }));
  expect(props.onVolume).toHaveBeenNthCalledWith(1, 35);
  expect(props.onVolume).toHaveBeenNthCalledWith(2, 0);
  rerender(<WatchControls {...props} volume={0} />);
  fireEvent.click(screen.getByRole("button", { name: "Bật âm thanh video" }));
  expect(props.onVolume).toHaveBeenLastCalledWith(70);
  fireEvent.click(screen.getByRole("button", { name: "Toàn màn hình" }));
  expect(props.onFullscreen).toHaveBeenCalledOnce();
  expect(props.onSeek).not.toHaveBeenCalled();
});

it("disables shared controls while waiting but allows local volume", () => {
  const { slider, props, rerender } = setup({ busy: true });
  expect((slider as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Tạm dừng chung" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Tiến 10 giây" }));
  expect(props.onSeek).not.toHaveBeenCalled();
  expect((screen.getByRole("slider", { name: "Âm lượng video của bạn" }) as HTMLInputElement).disabled).toBe(false);
  rerender(<WatchControls {...props} busy={false} ready={false} />);
  expect((slider as HTMLInputElement).disabled).toBe(true);
  rerender(<WatchControls {...props} busy={false} ready durationSeconds={0} />);
  expect((slider as HTMLInputElement).disabled).toBe(true);
});
