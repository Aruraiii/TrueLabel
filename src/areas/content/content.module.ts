import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BlogPost } from './models/blog-post.entity';
import { BlogCategory } from './models/blog-category.entity';
import { FoodProduct } from '../food-catalog/models/food-product.entity';
import { BlogService } from './services/blog.service';
import { BlogController } from './controllers/blog.controller';

@Module({
  imports: [TypeOrmModule.forFeature([BlogPost, BlogCategory, FoodProduct])],
  controllers: [BlogController],
  providers: [BlogService],
  exports: [BlogService],
})
export class ContentModule {}
