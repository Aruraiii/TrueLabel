import { FormulationDiffEngine, VersionSnapshotInput } from './formulation-diff.engine';

describe('FormulationDiffEngine (Feature F21)', () => {
  let engine: FormulationDiffEngine;

  beforeEach(() => {
    engine = new FormulationDiffEngine();
  });

  const baseV1: VersionSnapshotInput = {
    versionNumber: 1,
    changeSummary: 'Initial formulation',
    ingredients: [
      { name: 'Whole Grain Oats', isAllergen: false, hazardLevel: 'safe' },
      { name: 'Water', isAllergen: false, hazardLevel: 'safe' },
      { name: 'Sea Salt', isAllergen: false, hazardLevel: 'safe' },
    ],
    nutritionFacts: [
      { nutrient: 'Energy', amountPer100g: 48, unit: 'kcal' },
      { nutrient: 'Sugars', amountPer100g: 2.5, unit: 'g' },
      { nutrient: 'Salt', amountPer100g: 0.1, unit: 'g' },
    ],
    dietaryTags: ['Vegan', 'Dairy-Free'],
    servingSize: 250,
    servingUnit: 'ml',
    qualityScore: 86,
  };

  it('should detect added/removed ingredients and highlight new allergens and flagged additives', () => {
    // Arrange
    const v2: VersionSnapshotInput = {
      ...baseV1,
      versionNumber: 2,
      ingredients: [
        { name: 'Whole Grain Oats', isAllergen: false, hazardLevel: 'safe' },
        { name: 'Water', isAllergen: false, hazardLevel: 'safe' },
        {
          name: 'Soy Lecithin',
          isAllergen: true,
          allergenType: 'Soy',
          additiveCode: 'E322',
          hazardLevel: 'caution',
        },
        {
          name: 'Sodium Benzoate',
          isAllergen: false,
          additiveCode: 'E211',
          hazardLevel: 'warning',
        },
      ],
      qualityScore: 74,
    };

    // Act
    const diff = engine.diffVersions(baseV1, v2);

    // Assert
    expect(diff.fromVersion).toBe(1);
    expect(diff.toVersion).toBe(2);
    expect(diff.addedIngredients.map((i) => i.name)).toEqual([
      'Soy Lecithin',
      'Sodium Benzoate',
    ]);
    expect(diff.removedIngredients.map((i) => i.name)).toEqual(['Sea Salt']);
    expect(diff.newAllergens.map((i) => i.name)).toEqual(['Soy Lecithin']);
    expect(diff.newAllergens[0].allergenType).toBe('Soy');
    expect(diff.newFlaggedAdditives.map((i) => i.name)).toEqual([
      'Soy Lecithin',
      'Sodium Benzoate',
    ]);
    expect(diff.scoreDelta).toBe(-12);
    expect(diff.hasMaterialChanges).toBe(true);
  });

  it('should compute accurate nutrition label deltas including added and removed nutrients', () => {
    // Arrange
    const v2: VersionSnapshotInput = {
      ...baseV1,
      versionNumber: 2,
      nutritionFacts: [
        { nutrient: 'Energy', amountPer100g: 48, unit: 'kcal' },
        { nutrient: 'Sugars', amountPer100g: 6.0, unit: 'g' },
        { nutrient: 'Protein', amountPer100g: 1.5, unit: 'g' },
      ],
    };

    // Act
    const diff = engine.diffVersions(baseV1, v2);

    // Assert
    const energy = diff.nutritionDiffs.find((n) => n.nutrient === 'Energy');
    const sugars = diff.nutritionDiffs.find((n) => n.nutrient === 'Sugars');
    const salt = diff.nutritionDiffs.find((n) => n.nutrient === 'Salt');
    const protein = diff.nutritionDiffs.find((n) => n.nutrient === 'Protein');

    expect(energy?.status).toBe('unchanged');
    expect(sugars?.status).toBe('increased');
    expect(sugars?.delta).toBe(3.5);
    expect(salt?.status).toBe('removed');
    expect(protein?.status).toBe('added');
    expect(protein?.currentAmount).toBe(1.5);
  });

  it('should detect dietary tag changes and serving size updates', () => {
    // Arrange
    const v2: VersionSnapshotInput = {
      ...baseV1,
      versionNumber: 2,
      dietaryTags: ['Vegan', 'Gluten-Free'],
      servingSize: 200,
      servingUnit: 'ml',
    };

    // Act
    const diff = engine.diffVersions(baseV1, v2);

    // Assert
    expect(diff.addedDietaryTags).toEqual(['Gluten-Free']);
    expect(diff.removedDietaryTags).toEqual(['Dairy-Free']);
    expect(diff.servingChanged).toBe(true);
    expect(diff.previousServingLabel).toBe('250ml');
    expect(diff.currentServingLabel).toBe('200ml');
    expect(diff.hasMaterialChanges).toBe(true);
  });

  it('should report hasMaterialChanges=false when two snapshots are identical', () => {
    // Act
    const diff = engine.diffVersions(baseV1, { ...baseV1, versionNumber: 2 });

    // Assert
    expect(diff.hasMaterialChanges).toBe(false);
    expect(diff.addedIngredients).toHaveLength(0);
    expect(diff.removedIngredients).toHaveLength(0);
    expect(diff.newAllergens).toHaveLength(0);
    expect(diff.newFlaggedAdditives).toHaveLength(0);
  });
});
