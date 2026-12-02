import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import ChampAdresse from "./ChampAdresse";

function Hote({ chargerGoogle }: { chargerGoogle?: () => Promise<unknown> }) {
  const [v, setV] = useState("");
  return (
    <>
      <ChampAdresse id="a" valeur={v} onChange={setV} chargerGoogle={chargerGoogle} />
      <output data-testid="val">{v}</output>
    </>
  );
}

describe("ChampAdresse", () => {
  it("propose et normalise via Google Places (New)", async () => {
    const place = {
      fetchFields: vi.fn(async () => undefined),
      formattedAddress: "1 Rue de la Paix, 03410 Domérat, France",
      displayName: "1 Rue de la Paix",
      types: ["street_address"],
    };
    const lib = {
      AutocompleteSessionToken: class {},
      AutocompleteSuggestion: {
        fetchAutocompleteSuggestions: vi.fn(async () => ({
          suggestions: [{ placePrediction: { mainText: { text: "1 Rue de la Paix" }, secondaryText: { text: "Domérat" }, toPlace: () => place } }],
        })),
      },
    };
    const google = { maps: { importLibrary: vi.fn(async () => lib) } };
    render(<Hote chargerGoogle={async () => google} />);
    await waitFor(() => expect(google.maps.importLibrary).toHaveBeenCalled());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1 rue de la p" } });
    const option = await screen.findByRole("option", {}, { timeout: 2000 });
    expect(screen.getByText("Suggestions Google Maps")).toBeTruthy();
    fireEvent.mouseDown(option);
    await waitFor(() => expect(screen.getByTestId("val").textContent).toBe("1 Rue de la Paix, 03410 Domérat"));
  });

  it("se replie sur la Base Adresse Nationale si Google échoue", async () => {
    const lib = {
      AutocompleteSessionToken: class {},
      AutocompleteSuggestion: { fetchAutocompleteSuggestions: vi.fn(async () => { throw new Error("API not enabled"); }) },
    };
    const google = { maps: { importLibrary: vi.fn(async () => lib) } };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      features: [{ properties: { name: "8 Rue Victor Hugo", postcode: "03410", city: "Domérat", label: "8 Rue Victor Hugo 03410 Domérat" } }],
    })));
    render(<Hote chargerGoogle={async () => google} />);
    await waitFor(() => expect(google.maps.importLibrary).toHaveBeenCalled());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "8 rue victor" } });
    const option = await screen.findByRole("option", {}, { timeout: 2000 });
    expect(fetchMock).toHaveBeenCalled();
    fireEvent.mouseDown(option);
    await waitFor(() => expect(screen.getByTestId("val").textContent).toBe("8 Rue Victor Hugo 03410 Domérat"));
    fetchMock.mockRestore();
  });
});
