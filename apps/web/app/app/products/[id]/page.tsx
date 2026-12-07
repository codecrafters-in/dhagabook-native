"use client";
import { useParams } from "next/navigation";
import { ProductForm } from "../product-form";

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  return <ProductForm id={id} />;
}
