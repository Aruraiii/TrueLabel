import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from '../areas/identity/models/user.entity';
import { FoodProduct } from '../areas/food-catalog/models/food-product.entity';
import { Ingredient } from '../areas/food-catalog/models/ingredient.entity';
import { NutritionFact } from '../areas/food-catalog/models/nutrition-fact.entity';
import { PreferenceProfile } from '../areas/personal-food/models/preference-profile.entity';
import { FoodSafetyDocument } from '../areas/food-safety/models/food-safety-document.entity';
import { ManufacturerLicence } from '../areas/food-safety/models/manufacturer-licence.entity';
import { FoodBatch } from '../areas/food-safety/models/food-batch.entity';
import { FoodAlert } from '../areas/food-safety/models/food-alert.entity';
import { FoodReview } from '../areas/community/models/food-review.entity';
import { FoodReport } from '../areas/community/models/food-report.entity';
import { FoodRule } from '../areas/admin/models/food-rule.entity';
import { DietTemplate } from '../areas/diet/models/diet-template.entity';
import { BlogCategory } from '../areas/content/models/blog-category.entity';
import { BlogPost } from '../areas/content/models/blog-post.entity';
import { CatalogService } from '../areas/food-catalog/services/catalog.service';
import { IngredientAnalyzerService } from '../areas/food-catalog/services/ingredient-analyzer.service';
import { FoodScoreService } from '../areas/food-catalog/services/food-score.service';
import {
  SEED_USERS,
  SEED_PREFERENCES,
  SEED_FOOD_PRODUCTS,
  SEED_BANNED_PRODUCTS,
  SEED_MANUFACTURER_LICENCES,
  SEED_SAFETY_DOCUMENTS,
  SEED_FOOD_BATCHES,
  SEED_FOOD_ALERTS,
  SEED_REVIEWS,
  SEED_REPORTS,
  SEED_FOOD_RULES,
  SEED_DIET_TEMPLATES,
  SeedProductDefinition,
} from './seeds';

@Injectable()
export class SeedService {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
    @InjectRepository(Ingredient)
    private readonly ingredientRepo: Repository<Ingredient>,
    @InjectRepository(NutritionFact)
    private readonly nutritionRepo: Repository<NutritionFact>,
    @InjectRepository(PreferenceProfile)
    private readonly preferenceRepo: Repository<PreferenceProfile>,
    @InjectRepository(FoodSafetyDocument)
    private readonly documentRepo: Repository<FoodSafetyDocument>,
    @InjectRepository(ManufacturerLicence)
    private readonly licenceRepo: Repository<ManufacturerLicence>,
    @InjectRepository(FoodReview)
    private readonly reviewRepo: Repository<FoodReview>,
    @InjectRepository(FoodReport)
    private readonly reportRepo: Repository<FoodReport>,
    @Optional()
    @InjectRepository(FoodRule)
    private readonly foodRuleRepo?: Repository<FoodRule>,
    @Optional()
    @InjectRepository(BlogCategory)
    private readonly blogCategoryRepo?: Repository<BlogCategory>,
    @Optional()
    @InjectRepository(BlogPost)
    private readonly blogPostRepo?: Repository<BlogPost>,
    @Optional()
    @InjectRepository(DietTemplate)
    private readonly dietTemplateRepo?: Repository<DietTemplate>,
    @Optional()
    @InjectRepository(FoodBatch)
    private readonly batchRepo?: Repository<FoodBatch>,
    @Optional()
    @InjectRepository(FoodAlert)
    private readonly alertRepo?: Repository<FoodAlert>,
    @Optional()
    private readonly catalogService?: CatalogService,
    @Optional()
    private readonly ingredientAnalyzer?: IngredientAnalyzerService,
    @Optional()
    private readonly foodScoreService?: FoodScoreService,
  ) {}

  /**
   * Dedicated entrypoint to execute full database seeding.
   * Invoked explicitly via dedicated CLI command (npm run seed).
   */
  async runSeed(): Promise<void> {
    this.logger.log('Starting TrueLabel modular curated seed synchronization...');
    await this.cleanLegacyDemoProducts();
    await this.seedUsers();
    const activeRules = await this.seedFoodRules();
    await this.seedFoodProducts(activeRules);
    await this.seedPreferences();
    await this.seedManufacturerLicences();
    await this.seedFoodSafetyDocuments();
    await this.seedFoodBatches();
    await this.seedFoodAlerts();
    await this.seedCommunityReviewsAndReports();
    await this.seedDietTemplates();
    await this.seedBlogContent();
    if (this.foodScoreService) {
      await this.foodScoreService.getActiveConfig();
      const scoreSummary = await this.foodScoreService.recalculateAllScores('seed');
      this.logger.log(
        `F04 quality score synchronization: evaluated ${scoreSummary.productsEvaluated} products, updated ${scoreSummary.productsUpdated} scores, recorded ${scoreSummary.snapshotsRecorded} snapshots.`,
      );
    }
    this.logger.log('TrueLabel modular curated seed synchronization completed successfully.');
  }

  /**
   * Seed administrative food analysis rules (Feature F03) idempotently by name + categoryScope.
   */
  private async seedFoodRules(): Promise<FoodRule[]> {
    if (!this.foodRuleRepo) {
      this.logger.warn('FoodRule repository not injected; skipping food rule seeding.');
      return [];
    }

    const existingRules = await this.foodRuleRepo.find();
    for (const def of SEED_FOOD_RULES) {
      const targetScope = def.categoryScope?.trim() || null;
      const existing = existingRules.find(
        (r) =>
          r.name.toLowerCase() === def.name.toLowerCase() &&
          (r.categoryScope || null) === targetScope,
      );

      if (!existing) {
        const created = await this.foodRuleRepo.save(
          this.foodRuleRepo.create({
            name: def.name,
            pattern: def.pattern,
            ruleType: def.ruleType,
            additiveCode: def.additiveCode || null,
            allergenType: def.allergenType || null,
            categoryScope: targetScope,
            hazardLevel: def.hazardLevel,
            fdaStatus: def.fdaStatus,
            euStatus: def.euStatus,
            explanation: def.explanation,
            source: def.source,
            isActive: def.isActive ?? true,
          }),
        );
        existingRules.push(created);
      } else {
        existing.pattern = def.pattern;
        existing.ruleType = def.ruleType;
        existing.additiveCode = def.additiveCode || null;
        existing.allergenType = def.allergenType || null;
        existing.hazardLevel = def.hazardLevel;
        existing.fdaStatus = def.fdaStatus;
        existing.euStatus = def.euStatus;
        existing.explanation = def.explanation;
        existing.source = def.source;
        if (def.isActive !== undefined) {
          existing.isActive = def.isActive;
        }
        await this.foodRuleRepo.save(existing);
      }
    }

    this.logger.log(`Synchronized ${SEED_FOOD_RULES.length} F03 regulatory food analysis rules.`);
    return this.foodRuleRepo.find({
      where: { isActive: true },
      order: { id: 'ASC' },
    });
  }

  /**
   * Purge legacy placeholder barcodes if present in database.
   */
  private async cleanLegacyDemoProducts(): Promise<void> {
    const legacyBarcodes = ['9312345678901', '8901234567891', '5201234567892', '7612345678903'];
    for (const barcode of legacyBarcodes) {
      const legacy = await this.productRepo.findOne({ where: { barcode } });
      if (legacy) {
        await this.productRepo.remove(legacy);
        this.logger.log(`Purged legacy placeholder product: ${legacy.name} (${barcode})`);
      }
    }
  }

  /**
   * Seed authentic users across all 4 system roles (Consumers, Manufacturers, Inspectors, Admins).
   */
  private async seedUsers(): Promise<void> {
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('password123', salt);

    for (const u of SEED_USERS) {
      const existing = await this.userRepo.findOne({ where: { email: u.email } });
      if (!existing) {
        await this.userRepo.save(
          this.userRepo.create({
            name: u.name,
            email: u.email,
            role: u.role,
            passwordHash,
            isVerified: u.isVerified ?? true,
          }),
        );
      } else {
        let changed = false;
        if (existing.name !== u.name) {
          existing.name = u.name;
          changed = true;
        }
        if (existing.role !== u.role) {
          existing.role = u.role;
          changed = true;
        }
        if (changed) {
          await this.userRepo.save(existing);
        }
      }
    }
    this.logger.log(`Synchronized ${SEED_USERS.length} system users across all roles.`);
  }

  /**
   * Seed curated food catalog across all 7 categories (active & banned items),
   * then evaluate all declared ingredients against the active F03 FoodRule base.
   */
  private async seedFoodProducts(activeRules: FoodRule[] = []): Promise<void> {
    const defaultManufacturer = await this.userRepo.findOne({
      where: { email: 'manufacturer@truelabel.demo' },
    });
    const adminUser = await this.userRepo.findOne({
      where: { email: 'admin@truelabel.demo' },
    });
    const defaultMfgId = defaultManufacturer?.id || 1;

    // Build manufacturer email to user map for fast association
    const allUsers = await this.userRepo.find({ select: ['id', 'email', 'role'] });
    const userEmailMap = new Map<string, User>();
    for (const u of allUsers) {
      userEmailMap.set(u.email.toLowerCase(), u);
    }

    const analyzer = this.ingredientAnalyzer || new IngredientAnalyzerService();

    const allProducts: SeedProductDefinition[] = [
      ...SEED_FOOD_PRODUCTS,
      ...SEED_BANNED_PRODUCTS,
    ];

    for (const prodData of allProducts) {
      let mfgId = defaultMfgId;
      if (prodData.manufacturerEmail) {
        const foundMfg = userEmailMap.get(prodData.manufacturerEmail.toLowerCase());
        if (foundMfg) {
          mfgId = foundMfg.id;
        }
      }

      const existing = await this.productRepo.findOne({
        where: { barcode: prodData.barcode },
        relations: ['ingredients', 'nutritionFacts'],
      });

      const analyzedIngredients = analyzer.analyzeDeclaredIngredients(
        prodData.ingredients,
        activeRules,
        prodData.category,
      );

      if (!existing) {
        const product = await this.productRepo.save(
          this.productRepo.create({
            name: prodData.name,
            brand: prodData.brand,
            category: prodData.category,
            subCategory: prodData.subCategory || null,
            barcode: prodData.barcode,
            description: prodData.description,
            servingSize: prodData.servingSize,
            servingUnit: prodData.servingUnit,
            status: prodData.status,
            qualityScore: prodData.qualityScore,
            manufacturerId: mfgId,
            dietaryTags: prodData.dietaryTags,
            banReason: prodData.banReason || null,
            bannedAt: prodData.bannedAt || null,
            bannedBy: prodData.status === 'banned' ? (adminUser?.id || null) : null,
          }),
        );

        // Save declared ingredients with persisted F03 classification
        const ingredientEntities = analyzedIngredients.map((ing) =>
          this.ingredientRepo.create({
            name: ing.name,
            isAllergen: ing.isAllergen,
            allergenType: ing.allergenType || (null as any),
            additiveCode: ing.additiveCode || (null as any),
            hazardLevel: ing.hazardLevel,
            explanation: ing.explanation,
            analysisStatus: ing.analysisStatus,
            matchedRuleId: ing.matchedRuleId,
            ruleSource: ing.ruleSource,
            fdaStatus: ing.fdaStatus,
            euStatus: ing.euStatus,
            product,
          }),
        );
        await this.ingredientRepo.save(ingredientEntities);

        // Save official nutrition facts
        const factEntities = prodData.nutritionFacts.map((fact) =>
          this.nutritionRepo.create({
            nutrient: fact.nutrient,
            amountPer100g: fact.amountPer100g,
            amountPerServing: fact.amountPerServing || (null as any),
            unit: fact.unit,
            dailyValuePercentage: fact.dailyValuePercentage || (null as any),
            product,
          }),
        );
        await this.nutritionRepo.save(factEntities);

        this.logger.log(`Seeded new product: ${product.brand} ${product.name} [${product.barcode}] (${product.status})`);
      } else {
        // Idempotently update product attributes
        existing.name = prodData.name;
        existing.brand = prodData.brand;
        existing.category = prodData.category;
        existing.subCategory = prodData.subCategory || null;
        existing.description = prodData.description;
        existing.servingSize = prodData.servingSize;
        existing.servingUnit = prodData.servingUnit;
        existing.status = prodData.status;
        existing.qualityScore = prodData.qualityScore;
        existing.dietaryTags = prodData.dietaryTags;
        existing.manufacturerId = mfgId;
        if (prodData.banReason) existing.banReason = prodData.banReason;
        if (prodData.bannedAt) existing.bannedAt = prodData.bannedAt;
        if (prodData.status === 'banned' && !existing.bannedBy) {
          existing.bannedBy = adminUser?.id || null;
        }
        await this.productRepo.save(existing);

        // If ingredients are missing, populate them
        if (!existing.ingredients || existing.ingredients.length === 0) {
          const ingredientEntities = analyzedIngredients.map((ing) =>
            this.ingredientRepo.create({
              name: ing.name,
              isAllergen: ing.isAllergen,
              allergenType: ing.allergenType || (null as any),
              additiveCode: ing.additiveCode || (null as any),
              hazardLevel: ing.hazardLevel,
              explanation: ing.explanation,
              analysisStatus: ing.analysisStatus,
              matchedRuleId: ing.matchedRuleId,
              ruleSource: ing.ruleSource,
              fdaStatus: ing.fdaStatus,
              euStatus: ing.euStatus,
              product: existing,
            }),
          );
          await this.ingredientRepo.save(ingredientEntities);
        }

        // If nutrition facts are missing, populate them
        if (!existing.nutritionFacts || existing.nutritionFacts.length === 0) {
          const factEntities = prodData.nutritionFacts.map((fact) =>
            this.nutritionRepo.create({
              nutrient: fact.nutrient,
              amountPer100g: fact.amountPer100g,
              amountPerServing: fact.amountPerServing || (null as any),
              unit: fact.unit,
              dailyValuePercentage: fact.dailyValuePercentage || (null as any),
              product: existing,
            }),
          );
          await this.nutritionRepo.save(factEntities);
        }
      }
    }

    await this.backfillMissingSubCategories();

    // Recalculate all catalog products & ingredients against active F03 rules
    if (this.catalogService && typeof this.catalogService.recalculateAllWithRules === 'function') {
      const summary = await this.catalogService.recalculateAllWithRules(activeRules);
      this.logger.log(
        `F03 rule recalculation summary: ${summary.matchedCount} matched, ${summary.unknownCount} unclassified across ${summary.productsEvaluated} products (${summary.ingredientsUpdated} updated).`,
      );
    }

    this.logger.log(`Synchronized ${allProducts.length} food catalog products (active + statutory quarantined).`);
  }

  /**
   * Ensure every existing catalog food in the database has a canonical subCategory
   * so F17 recommendations and product dossiers always match comparable food groups.
   */
  private async backfillMissingSubCategories(): Promise<void> {
    const allFoods = await this.productRepo.find();
    let updatedCount = 0;

    for (const food of allFoods) {
      if (food.subCategory && food.subCategory.trim().length > 0) {
        continue;
      }
      const inferred = this.inferSubCategory(food.category, food.name);
      if (inferred) {
        food.subCategory = inferred;
        await this.productRepo.save(food);
        updatedCount++;
      }
    }

    if (updatedCount > 0) {
      this.logger.log(`Backfilled subCategory on ${updatedCount} existing food product(s).`);
    }
  }

  private inferSubCategory(category: string, name: string): string | null {
    const text = (name || '').toLowerCase();
    switch ((category || '').trim()) {
      case 'Dairy & Plant Milks':
        if (/\b(yogurt|yoghurt|kefir|lassi|curd|skyr)\b/.test(text)) return 'Yogurt & Cultured Dairy';
        if (/\b(cheese|paneer|cheddar|mozzarella|parmesan|feta|gouda)\b/.test(text)) return 'Cheese & Solid Dairy';
        return 'Milks & Plant Drinks';
      case 'Beverages':
        if (/\b(tea|coffee|espresso|matcha|latte|chai|cappuccino)\b/.test(text)) return 'Teas & Coffees';
        return 'Ready-to-Drink Beverages';
      case 'Bakery & Bread':
        if (/\b(biscuit|cookie|wafer|cracker|rusk)\b/.test(text)) return 'Biscuits, Cookies & Wafers';
        return 'Breads & Loaves';
      case 'Snacks & Confectionery':
        if (/\b(chip|crisp|cracker|pretzel|popcorn|puff|nuts?|almond|cashew|savory)\b/.test(text)) {
          return 'Savory Chips & Crackers';
        }
        if (/\b(jelly|candy|gummy|mint|toffee|lollipop|confection)\b/.test(text)) {
          return 'Candy & Confectionery';
        }
        return 'Chocolate & Sweet Snacks';
      case 'Cereals & Breakfast':
        if (/\b(seed|chia|flax|hemp|topping)\b/.test(text)) return 'Seeds & Toppings';
        return 'Breakfast Cereals & Oats';
      case 'Pantry & Condiments':
        if (/\b(honey|sweetener|syrup|sugar|stevia|molasses|jaggery)\b/.test(text)) return 'Honey & Sweeteners';
        if (/\b(oil|ghee|butter|margarine|shortening)\b/.test(text)) return 'Cooking Oils & Fats';
        if (/\b(peanut butter|almond butter|tahini|nut spread|hazelnut spread)\b/.test(text)) {
          return 'Nut & Seed Spreads';
        }
        if (/\b(vinegar|soy sauce|tamari|worcestershire|fish sauce)\b/.test(text)) {
          return 'Fermented Liquid Seasonings';
        }
        if (/\b(pasta|spaghetti|macaroni|noodle|rice|quinoa|lentil|flour)\b/.test(text)) {
          return 'Dry Pasta & Grains';
        }
        if (/\b(spice|curry|turmeric|pepper|cumin|masala|oregano|seasoning|chili)\b/.test(text)) {
          return 'Spices & Seasonings';
        }
        return 'Sauces & Dipping Condiments';
      case 'Packaged Meals':
        return 'Prepared & Packaged Meals';
      default:
        return null;
    }
  }

  /**
   * Seed consumer personal preference profiles.
   */
  private async seedPreferences(): Promise<void> {
    for (const pref of SEED_PREFERENCES) {
      const consumer = await this.userRepo.findOne({
        where: { email: pref.userEmail },
      });
      if (!consumer) continue;

      const existing = await this.preferenceRepo.findOne({
        where: { userId: consumer.id },
      });

      if (!existing) {
        await this.preferenceRepo.save(
          this.preferenceRepo.create({
            userId: consumer.id,
            allergies: pref.allergies,
            dietaryPreferences: pref.dietaryPreferences,
            dislikedIngredients: pref.dislikedIngredients,
            calorieGoal: pref.calorieGoal,
            maxSugarPerServing: pref.maxSugarPerServing,
            maxSodiumPerServing: pref.maxSodiumPerServing,
            minProteinPerServing: pref.minProteinPerServing,
            age: pref.age,
            gender: pref.gender,
            heightCm: pref.heightCm,
            weightKg: pref.weightKg,
            activityLevel: pref.activityLevel,
          }),
        );
      } else {
        existing.allergies = pref.allergies;
        existing.dietaryPreferences = pref.dietaryPreferences;
        existing.dislikedIngredients = pref.dislikedIngredients;
        existing.calorieGoal = pref.calorieGoal;
        existing.maxSugarPerServing = pref.maxSugarPerServing;
        existing.maxSodiumPerServing = pref.maxSodiumPerServing;
        existing.minProteinPerServing = pref.minProteinPerServing;
        existing.age = pref.age;
        existing.gender = pref.gender;
        existing.heightCm = pref.heightCm;
        existing.weightKg = pref.weightKg;
        existing.activityLevel = pref.activityLevel;
        await this.preferenceRepo.save(existing);
      }
    }
    this.logger.log(`Synchronized ${SEED_PREFERENCES.length} consumer preference profiles.`);
  }

  /**
   * Seed manufacturer regulatory licences.
   */
  private async seedManufacturerLicences(): Promise<void> {
    for (const lic of SEED_MANUFACTURER_LICENCES) {
      const existing = await this.licenceRepo.findOne({
        where: { licenceNumber: lic.licenceNumber },
      });

      if (!existing) {
        await this.licenceRepo.save(this.licenceRepo.create(lic));
      } else {
        existing.companyName = lic.companyName;
        existing.authority = lic.authority;
        existing.category = lic.category;
        existing.issueDate = lic.issueDate;
        existing.expiryDate = lic.expiryDate;
        existing.status = lic.status;
        existing.address = lic.address;
        await this.licenceRepo.save(existing);
      }
    }
    this.logger.log(`Synchronized ${SEED_MANUFACTURER_LICENCES.length} manufacturer licences.`);
  }

  /**
   * Seed food safety audit certificates and laboratory test documents.
   */
  private async seedFoodSafetyDocuments(): Promise<void> {
    const defaultMfg = await this.userRepo.findOne({
      where: { email: 'manufacturer@truelabel.demo' },
    });
    const defaultMfgId = defaultMfg?.id || 1;

    const inspectors = await this.userRepo.find({
      where: { role: 'inspector' },
      select: ['id', 'name', 'email'],
    });
    const defaultInspector = inspectors[0];

    for (const doc of SEED_SAFETY_DOCUMENTS) {
      let mfgId = defaultMfgId;
      if (doc.manufacturerEmail) {
        const mfgUser = await this.userRepo.findOne({
          where: { email: doc.manufacturerEmail },
        });
        if (mfgUser) mfgId = mfgUser.id;
      }

      let reviewedById: number | undefined;
      if (doc.reviewedByName && defaultInspector) {
        reviewedById = defaultInspector.id;
      }

      const existing = await this.documentRepo.findOne({
        where: { certificateNumber: doc.certificateNumber },
      });

      if (!existing) {
        await this.documentRepo.save(
          this.documentRepo.create({
            manufacturerId: mfgId,
            companyName: doc.companyName,
            documentType: doc.documentType,
            certificateNumber: doc.certificateNumber,
            issuer: doc.issuer,
            issueDate: doc.issueDate,
            expiryDate: doc.expiryDate,
            fileUrl: doc.fileUrl,
            status: doc.status,
            rejectionReason: doc.rejectionReason,
            reviewedById,
            reviewedByName: doc.reviewedByName,
            reviewDate: doc.reviewDate,
            notes: doc.notes,
          }),
        );
      } else {
        existing.manufacturerId = mfgId;
        existing.companyName = doc.companyName;
        existing.documentType = doc.documentType;
        existing.issuer = doc.issuer;
        existing.issueDate = doc.issueDate;
        existing.expiryDate = doc.expiryDate;
        existing.fileUrl = doc.fileUrl;
        existing.status = doc.status;
        existing.rejectionReason = doc.rejectionReason || existing.rejectionReason;
        existing.reviewedById = reviewedById || existing.reviewedById;
        existing.reviewedByName = doc.reviewedByName || existing.reviewedByName;
        existing.reviewDate = doc.reviewDate || existing.reviewDate;
        existing.notes = doc.notes || existing.notes;
        await this.documentRepo.save(existing);
      }
    }
    this.logger.log(`Synchronized ${SEED_SAFETY_DOCUMENTS.length} food safety compliance documents.`);
  }

  /**
   * Seed curated food batches (Feature F07) idempotently by batchCode.
   */
  private async seedFoodBatches(): Promise<void> {
    if (!this.batchRepo) {
      return;
    }

    const inspectors = await this.userRepo.find({
      where: { role: 'inspector' },
      select: ['id', 'name'],
    });
    const defaultInspector = inspectors[0];

    for (const def of SEED_FOOD_BATCHES) {
      const product = await this.productRepo.findOne({
        where: { barcode: def.productBarcode },
        select: ['id', 'name', 'brand', 'barcode', 'manufacturerId'],
      });
      if (!product) continue;

      const normalizedCode = def.batchCode.trim().toUpperCase();
      const existing = await this.batchRepo.findOne({
        where: { batchCode: normalizedCode },
      });

      const isFlagged = def.flaggedStatus !== 'active';
      const flaggedById = isFlagged && defaultInspector ? defaultInspector.id : null;
      const flaggedByName = isFlagged ? (def.flaggedByName || defaultInspector?.name || null) : null;
      const flaggedAt = isFlagged ? new Date('2026-11-20T10:00:00.000Z') : null;

      if (!existing) {
        await this.batchRepo.save(
          this.batchRepo.create({
            batchCode: normalizedCode,
            productId: product.id,
            manufacturerId: product.manufacturerId,
            productName: product.name,
            productBrand: product.brand || null,
            productBarcode: product.barcode,
            manufacturingDate: def.manufacturingDate,
            expiryDate: def.expiryDate,
            flaggedStatus: def.flaggedStatus,
            flagReason: def.flagReason || null,
            flaggedById,
            flaggedByName,
            flaggedAt,
            facilityLocation: def.facilityLocation || null,
            quantityUnits: def.quantityUnits ?? null,
            notes: def.notes || null,
          }),
        );
      } else {
        existing.productId = product.id;
        existing.manufacturerId = product.manufacturerId;
        existing.productName = product.name;
        existing.productBrand = product.brand || null;
        existing.productBarcode = product.barcode;
        existing.manufacturingDate = def.manufacturingDate;
        existing.expiryDate = def.expiryDate;
        existing.flaggedStatus = def.flaggedStatus;
        existing.flagReason = def.flagReason || null;
        existing.flaggedById = flaggedById;
        existing.flaggedByName = flaggedByName;
        existing.flaggedAt = flaggedAt;
        existing.facilityLocation = def.facilityLocation || null;
        existing.quantityUnits = def.quantityUnits ?? null;
        existing.notes = def.notes || null;
        await this.batchRepo.save(existing);
      }
    }

    this.logger.log(`Synchronized ${SEED_FOOD_BATCHES.length} F07 food batches.`);
  }

  /**
   * Seed curated food recalls and safety advisories (Feature F08) idempotently by referenceCode.
   */
  private async seedFoodAlerts(): Promise<void> {
    if (!this.alertRepo) {
      return;
    }

    const inspectors = await this.userRepo.find({
      where: { role: 'inspector' },
      select: ['id', 'name'],
    });
    const defaultInspector = inspectors[0];

    for (const def of SEED_FOOD_ALERTS) {
      const product = await this.productRepo.findOne({
        where: { barcode: def.productBarcode },
        select: ['id', 'name', 'brand', 'barcode'],
      });
      if (!product) continue;

      const normalizedBatchCode = def.batchCode ? def.batchCode.trim().toUpperCase() : null;
      let batchId: number | null = null;
      if (normalizedBatchCode && this.batchRepo) {
        const batch = await this.batchRepo.findOne({
          where: { batchCode: normalizedBatchCode },
          select: ['id'],
        });
        batchId = batch?.id ?? null;
      }

      const issuedBy =
        inspectors.find((i) => i.name === def.issuedByName) || defaultInspector;
      const issuedById = issuedBy?.id || 1;
      const issuedByName = def.issuedByName || issuedBy?.name || 'Food Safety Inspector';
      const issuedAt = new Date(def.issuedAt);

      const isClosed = def.status === 'closed';
      const closedBy = isClosed
        ? inspectors.find((i) => i.name === def.closedByName) || defaultInspector
        : null;
      const closedById = isClosed ? closedBy?.id || 1 : null;
      const closedByName = isClosed
        ? def.closedByName || closedBy?.name || issuedByName
        : null;
      const closedAt = isClosed && def.closedAt ? new Date(def.closedAt) : null;
      const closureNote = isClosed ? def.closureNote || null : null;

      const existing = await this.alertRepo.findOne({
        where: { referenceCode: def.referenceCode },
      });

      if (!existing) {
        await this.alertRepo.save(
          this.alertRepo.create({
            referenceCode: def.referenceCode,
            productId: product.id,
            productName: product.name,
            productBrand: product.brand || null,
            productBarcode: product.barcode,
            batchId,
            batchCode: normalizedBatchCode,
            alertType: def.alertType,
            severity: def.severity,
            status: def.status,
            title: def.title,
            reason: def.reason,
            guidance: def.guidance || null,
            affectedStartDate: def.affectedStartDate || null,
            affectedEndDate: def.affectedEndDate || null,
            sourceReportRef: def.sourceReportRef || null,
            issuedById,
            issuedByName,
            issuedAt,
            closedById,
            closedByName,
            closedAt,
            closureNote,
            watchersNotifiedCount: 0,
          }),
        );
      } else {
        existing.productId = product.id;
        existing.productName = product.name;
        existing.productBrand = product.brand || null;
        existing.productBarcode = product.barcode;
        existing.batchId = batchId;
        existing.batchCode = normalizedBatchCode;
        existing.alertType = def.alertType;
        existing.severity = def.severity;
        existing.status = def.status;
        existing.title = def.title;
        existing.reason = def.reason;
        existing.guidance = def.guidance || null;
        existing.affectedStartDate = def.affectedStartDate || null;
        existing.affectedEndDate = def.affectedEndDate || null;
        existing.sourceReportRef = def.sourceReportRef || null;
        existing.issuedById = issuedById;
        existing.issuedByName = issuedByName;
        existing.issuedAt = issuedAt;
        existing.closedById = closedById;
        existing.closedByName = closedByName;
        existing.closedAt = closedAt;
        existing.closureNote = closureNote;
        await this.alertRepo.save(existing);
      }
    }

    this.logger.log(`Synchronized ${SEED_FOOD_ALERTS.length} F08 food recalls and advisories.`);
  }

  /**
   * Seed credibility-weighted consumer reviews and safety complaint reports.
   * Includes intentional 3-consumer batch cluster anomaly on BATCH-FRT-2026-09.
   */
  private async seedCommunityReviewsAndReports(): Promise<void> {
    // Seed reviews
    for (const rev of SEED_REVIEWS) {
      const product = await this.productRepo.findOne({
        where: { barcode: rev.productBarcode },
        select: ['id', 'barcode'],
      });
      const user = await this.userRepo.findOne({
        where: { email: rev.userEmail },
        select: ['id', 'email'],
      });

      if (!product || !user) continue;

      const existing = await this.reviewRepo.findOne({
        where: { productId: product.id, userId: user.id },
      });

      if (!existing) {
        await this.reviewRepo.save(
          this.reviewRepo.create({
            productId: product.id,
            userId: user.id,
            tasteRating: rev.tasteRating,
            labelAccuracyRating: rev.labelAccuracyRating,
            packagingRating: rev.packagingRating,
            purchaseExperienceRating: rev.purchaseExperienceRating,
            rating: rev.rating,
            credibilityWeight: rev.credibilityWeight,
            visibility: rev.visibility,
            title: rev.title,
            comment: rev.comment,
            manufacturerReply: rev.manufacturerReply || null,
            repliedAt: rev.repliedAt || null,
          }),
        );
      }
    }
    this.logger.log(`Synchronized ${SEED_REVIEWS.length} community reviews.`);

    // Seed safety complaint reports
    for (const rep of SEED_REPORTS) {
      const product = await this.productRepo.findOne({
        where: { barcode: rep.productBarcode },
        select: ['id', 'barcode'],
      });
      const user = await this.userRepo.findOne({
        where: { email: rep.userEmail },
        select: ['id', 'email'],
      });

      if (!product || !user) continue;

      const existing = await this.reportRepo.findOne({
        where: { referenceNumber: rep.referenceNumber },
      });

      if (!existing) {
        await this.reportRepo.save(
          this.reportRepo.create({
            productId: product.id,
            userId: user.id,
            category: rep.category,
            batchCode: rep.batchCode || null,
            purchasePlace: rep.purchasePlace,
            referenceNumber: rep.referenceNumber,
            description: rep.description,
            status: rep.status,
          }),
        );
      }
    }
    this.logger.log(`Synchronized ${SEED_REPORTS.length} safety complaint reports.`);
  }

  /**
   * Seed clinically sourced N4 diet templates idempotently by templateKey.
   */
  private async seedDietTemplates(): Promise<void> {
    if (!this.dietTemplateRepo) {
      return;
    }
    for (const tmpl of SEED_DIET_TEMPLATES) {
      const existing = await this.dietTemplateRepo.findOne({
        where: { templateKey: tmpl.templateKey },
      });
      if (!existing) {
        await this.dietTemplateRepo.save(this.dietTemplateRepo.create(tmpl));
      } else {
        existing.name = tmpl.name;
        existing.goalType = tmpl.goalType;
        existing.description = tmpl.description;
        existing.calorieAdjustment = tmpl.calorieAdjustment;
        existing.proteinPct = tmpl.proteinPct;
        existing.carbsPct = tmpl.carbsPct;
        existing.fatPct = tmpl.fatPct;
        existing.sourceCitation = tmpl.sourceCitation;
        existing.reviewStatus = tmpl.reviewStatus;
        existing.reviewedByRole = tmpl.reviewedByRole;
        existing.isActive = tmpl.isActive;
        await this.dietTemplateRepo.save(existing);
      }
    }
    this.logger.log(`Synchronized ${SEED_DIET_TEMPLATES.length} N4 diet plan templates.`);
  }

  /**
   * Seed Feature N6 health & food blog categories and posts idempotently by slug.
   */
  private async seedBlogContent(): Promise<void> {
    if (!this.blogCategoryRepo || !this.blogPostRepo) {
      return;
    }

    const categoriesSeed = [
      {
        name: 'Label Literacy',
        slug: 'label-literacy',
        description: 'How to read nutrition panels, serving bases, and ingredient lists.',
      },
      {
        name: 'Additive Watch',
        slug: 'additive-watch',
        description: 'Understanding E-numbers, preservatives, and regulatory thresholds.',
      },
      {
        name: 'Food Safety & Recalls',
        slug: 'food-safety-recalls',
        description: 'Batch verification, expiry checks, and allergen safety guidance.',
      },
      {
        name: 'Healthy Swaps',
        slug: 'healthy-swaps',
        description: 'Practical ways to lower sodium, added sugars, and saturated fats.',
      },
    ];

    const categoryBySlug = new Map<string, BlogCategory>();
    for (const catDef of categoriesSeed) {
      let cat = await this.blogCategoryRepo.findOne({ where: { slug: catDef.slug } });
      if (!cat) {
        cat = await this.blogCategoryRepo.save(this.blogCategoryRepo.create(catDef));
      }
      categoryBySlug.set(cat.slug, cat);
    }

    const adminUser = await this.userRepo.findOne({
      where: { role: 'admin' },
      select: ['id', 'name'],
    });
    const authorId = adminUser?.id ?? 1;
    const authorName = adminUser?.name ?? 'Lead System Admin';

    const sampleProducts = await this.productRepo.find({
      where: { status: 'active' },
      select: ['id'],
      take: 3,
      order: { id: 'ASC' },
    });
    const relatedIds = sampleProducts.map((p) => String(p.id));

    const postsSeed = [
      {
        title: 'How to Compare Packaged Foods Per 100g Without Marketing Tricks',
        slug: 'compare-packaged-foods-per-100g',
        summary:
          'Serving sizes vary wildly across brands. Learn why TrueLabel normalizes nutrition panels to 100g/100ml so you can compare sugar, sodium, and protein fairly.',
        body: `## Why Serving Sizes Mislead Shoppers\n\nA cereal box might list 30g per serving while a competing granola lists 55g. Comparing raw per-serving numbers makes the smaller serving look artificially lower in sugar.\n\n## Three Steps in the Grocery Aisle\n\n- Always check the per 100g or per 100ml column first.\n- Look at added sugars alongside total carbohydrates.\n- Use the TrueLabel Comparison Engine to compare up to three products in the same category.`,
        postType: 'article' as const,
        rawVideoUrl: null,
        embedUrl: null,
        status: 'published' as const,
        scheduledAt: null,
        publishedAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000),
        categoryId: categoryBySlug.get('label-literacy')?.id ?? null,
        relatedProductIds: relatedIds,
      },
      {
        title: 'Video Guide: Scanning Barcodes & Checking Allergen Warnings on TrueLabel',
        slug: 'video-guide-scanning-barcodes-allergen-warnings',
        summary:
          'A walkthrough of TrueLabel barcode scanning, explainable 0–100 food quality scores, and instant Big-9 allergen alerts.',
        body: `## Watch the Walkthrough\n\nThis short video demonstrates how consumers can scan packaged food barcodes in-store, inspect the 5-pillar quality score breakdown, and review personalized allergen flags.\n\n- Always verify physical package labels if you have severe allergies.\n- Save frequently bought items to your Watchlist for formulation change alerts.`,
        postType: 'video' as const,
        rawVideoUrl: 'https://www.youtube.com/watch?v=E8ALHdqVbfQ',
        embedUrl: 'https://www.youtube-nocookie.com/embed/E8ALHdqVbfQ',
        status: 'published' as const,
        scheduledAt: null,
        publishedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        categoryId: categoryBySlug.get('food-safety-recalls')?.id ?? null,
        relatedProductIds: relatedIds,
      },
      {
        title: 'Decoding E-Numbers: Which Preservatives & Emulsifiers Matter Most',
        slug: 'decoding-e-numbers-preservatives-emulsifiers',
        summary:
          'Not every E-number is harmful—Vitamin C is E300. Here is how TrueLabel separates safe nutrients from flagged synthetic additives.',
        body: `## Separating Fact from Fear\n\nRegulatory codes like E300 (ascorbic acid) and E322 (lecithin) are standard across EU and international labels.\n\n## What TrueLabel Flags\n\n- Unclassified or vague terms such as "artificial flavors" are never assumed safe.\n- Synthetic dyes and high-concern preservatives trigger clear explanations citing FDA and EU status.`,
        postType: 'article' as const,
        rawVideoUrl: null,
        embedUrl: null,
        status: 'published' as const,
        scheduledAt: null,
        publishedAt: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
        categoryId: categoryBySlug.get('additive-watch')?.id ?? null,
        relatedProductIds: relatedIds.slice(0, 2),
      },
    ];

    for (const def of postsSeed) {
      const existing = await this.blogPostRepo.findOne({ where: { slug: def.slug } });
      if (!existing) {
        await this.blogPostRepo.save(
          this.blogPostRepo.create({
            ...def,
            authorId,
            authorName,
          }),
        );
      }
    }

    this.logger.log(`Synchronized ${postsSeed.length} N6 health & food blog/vlog posts.`);
  }
}
