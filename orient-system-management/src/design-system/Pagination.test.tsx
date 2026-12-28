import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Pagination } from "./index";

function props() {
  return {
    page: 1,
    pageSize: 10,
    pageSizes: [10, 25, 50],
    totalItems: 21,
    onPageChange: vi.fn(),
    onPageSizeChange: vi.fn(),
    labels: {
      navigation: "Pages",
      pageSize: "Per page",
      previous: "Previous",
      next: "Next",
      page: (page: number) => "Page " + page,
    },
  };
}

test.each([0, 1, 10])(
  "bounds navigation to one page for %i records",
  (totalItems) => {
    const options = props();
    render(<Pagination {...options} totalItems={totalItems} />);
    expect(screen.getByRole("navigation", { name: "Pages" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "Page 1", current: "page" }),
    );
    expect(options.onPageChange).not.toHaveBeenCalled();
  },
);

test("clamps a changed total for display without rewriting the controlled page", () => {
  const options = props();
  const { rerender } = render(<Pagination {...options} page={0} />);
  expect(screen.getByRole("button", { current: "page" })).toHaveAccessibleName(
    "Page 1",
  );
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(options.onPageChange).toHaveBeenCalledExactlyOnceWith(2);
  rerender(<Pagination {...options} page={3} />);
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  expect(screen.getByRole("button", { current: "page" })).toHaveAccessibleName(
    "Page 3",
  );
  rerender(<Pagination {...options} page={3} totalItems={20} />);
  expect(screen.getByRole("button", { current: "page" })).toHaveAccessibleName(
    "Page 2",
  );
  expect(options.onPageChange).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(options.onPageChange).toHaveBeenLastCalledWith(1);
});

test("keeps a bounded page window and emits independent page and size choices", () => {
  const options = props();
  render(<Pagination {...options} page={12345} totalItems={10000000} />);
  expect(
    screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual([
    "Previous",
    "Page 1",
    "Page 12344",
    "Page 12345",
    "Page 12346",
    "Page 1000000",
    "Next",
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Page 1000000" }));
  expect(options.onPageChange).toHaveBeenCalledExactlyOnceWith(1000000);
  const size = screen.getByRole("combobox", { name: "Per page" });
  fireEvent.click(size);
  expect(
    screen.getAllByRole("option").map((option) => option.textContent),
  ).toEqual(["10", "25", "50"]);
  fireEvent.click(screen.getByRole("option", { name: "25" }));
  expect(options.onPageSizeChange).toHaveBeenCalledExactlyOnceWith(25);
  expect(size).toHaveTextContent("10");
  expect(options.onPageChange).toHaveBeenCalledOnce();
});
