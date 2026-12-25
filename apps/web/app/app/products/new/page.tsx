"use client";
import { ProductForm } from "../product-form";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

function Inner() { return <ProductForm copyFrom={useSearchParams().get("copy")} />; }
export default function NewProduct() { return <Suspense><Inner /></Suspense>; }
