import { describe, expect, it } from "vitest";
import { LiveSectorRegistry } from "../../server/src/frontier/LiveSectorRegistry";

describe("LiveSectorRegistry", () => {
  it("aggregates active human pilots across open rooms and drops ended/disposed rooms", () => {
    const reg = new LiveSectorRegistry();
    reg.registerRoom("r1", "theCrossfire");
    reg.registerRoom("r2", "theCrossfire");
    reg.registerRoom("r3", "theEye");

    reg.updateRoomCounts("r1", 2, 1);
    reg.updateRoomCounts("r2", 1, 0);
    reg.updateRoomCounts("r3", 0, 3);

    expect(reg.countsBySector().theCrossfire).toEqual({ humans: 3, machines: 1 });
    expect(reg.countsBySector().theEye).toEqual({ humans: 0, machines: 3 });
    expect(reg.countsBySector().asteroidBelt).toEqual({ humans: 0, machines: 0 });

    // Closing a room on match end stops advertising its pilots while lingering.
    reg.closeRoom("r1");
    expect(reg.countsBySector().theCrossfire).toEqual({ humans: 1, machines: 0 });

    // Re-updating counts overwrites idempotently (no drift on leave/reconnect).
    reg.updateRoomCounts("r2", 0, 0);
    expect(reg.countsBySector().theCrossfire).toEqual({ humans: 0, machines: 0 });

    // Disposing removes the room cleanly.
    reg.removeRoom("r3");
    expect(reg.countsBySector().theEye).toEqual({ humans: 0, machines: 0 });
  });
});
