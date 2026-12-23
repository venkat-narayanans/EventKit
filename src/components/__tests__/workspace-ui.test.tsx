import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ArrivalMap } from "@/components/organizer/ArrivalMap";
import { eventCountdown, eventStub } from "@/components/organizer/eventLook";
import { Count, Switch, Tabs } from "@/components/organizer/ui";

describe("event countdown", () => {
  const event = { startDate: "2027-01-16T09:00", endDate: "2027-01-17T21:00" };
  it.each([
    ["2027-01-10T23:00", "In 6 days"],
    ["2027-01-15T23:59", "Tomorrow"],
    ["2027-01-16T07:00", "Today"],
    ["2027-01-16T09:00", "Happening now"],
    ["2027-01-18T00:00", "Finished"],
  ])("at %s says %s", (now, words) => {
    expect(eventCountdown(event, new Date(now))).toBe(words);
  });
  it("does not guess when there is no date", () => {
    expect(eventCountdown({ startDate: "", endDate: "" })).toBe("No date yet");
  });
  it("gives an event the same colour whatever order the list is in", () => {
    const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(eventStub({ id: "b" }, all)).toBe(eventStub({ id: "b" }, [...all].reverse()));
    expect(eventStub({ id: "a" }, all)).not.toBe(eventStub({ id: "b" }, all));
  });
});

describe("workspace controls", () => {
  it("shows a new number once it has changed", () => {
    const { rerender, container } = render(<Count id="t" value={4} />);
    rerender(<Count id="t" value={7} />);
    expect(container.querySelector(".sr-only")?.textContent).toBe("7");
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("7");
  });

  it("switches and tabs report their state", () => {
    const flip = vi.fn();
    const pick = vi.fn();
    render(
      <>
        <Switch on label="Main entry is open" onChange={flip} />
        <Tabs label="Show" value="all" onChange={pick} items={[{ id: "all", label: "Everyone" }, { id: "here", label: "Here", count: 2 }]} />
      </>
    );
    const control = screen.getByRole("switch", { name: "Main entry is open" });
    expect(control.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(control);
    expect(flip).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /Here/ }));
    expect(pick).toHaveBeenCalledWith("here");
  });

  it("the arrival map counts people and opens a squad", () => {
    const open = vi.fn();
    const { container } = render(
      <ArrivalMap
        onOpen={open}
        squads={[
          { id: "s1", name: "Low Tide", members: [{ id: "m0", present: true }, { id: "m1", present: false }] },
          { id: "s2", name: "Culvert", members: [{ id: "m0", present: true }] },
        ]}
      />
    );
    expect(screen.getByRole("img", { name: "2 of 3 people have arrived" })).toBeTruthy();
    expect(container.querySelectorAll(".ws-seat.is-in")).toHaveLength(2);
    fireEvent.click(container.querySelectorAll(".ws-seat")[2]);
    expect(open).toHaveBeenCalledWith("s2");
  });
});
