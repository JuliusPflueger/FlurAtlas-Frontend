import { LandFeature, Marking, MarkingStatus, summarize } from './map.models';

function marking(id: number, status: MarkingStatus, area: number | null, year: number | null = null): Marking {
  const feature: LandFeature = {
    type: 'Feature', id: String(id), geometry: { type: 'Polygon', coordinates: [] },
    properties: {
      featureType: year ? 'AGRICULTURAL_FIELD' : 'CADASTRAL_PARCEL', source: 'test', sourceFeatureId: String(id),
      referenceYear: year, parcelNumber: year ? null : '1824/2', numerator: null, denominator: null,
      cadastralDistrict: null, municipality: null, areaSquareMeters: area, areaEstimated: !!year,
      landUse: null, cropCode: null, cropGroup: null, sourceRetrievedAt: ''
    }
  };
  return { id, status, feature, note: '', displayName: '', groupId: 1, tagIds: [], version: 0, createdAt: '', updatedAt: '' };
}

describe('Personal area statistics', () => {
  it('keeps reference years and cadastral areas separate', () => {
    const [parcel, year2024, year2025] = summarize([
      marking(1, 'OWNED', 4250), marking(2, 'LEASED', 120),
      marking(3, 'INTERESTED', null), marking(4, 'OWNED', 700, 2024), marking(5, 'LEASED', 800, 2025)
    ]);
    expect(parcel.totals.OWNED + parcel.totals.LEASED).toBe(4370);
    expect(parcel.counts.INTERESTED).toBe(1);
    expect(parcel.unknown).toBe(1);
    expect(year2024.year).toBe(2024);
    expect(year2024.totals.OWNED).toBe(700);
    expect(year2025.year).toBe(2025);
    expect(year2025.totals.LEASED).toBe(800);
  });
});
