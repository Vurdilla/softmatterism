;; Compiled and embedded in collective-deposition.mjs to avoid an extra fetch.
;; All products and sums use f64; each cell is rounded once when stored as f32.
(module
  (import "env" "memory" (memory 1))
  (func (export "add") (param $dest i32) (param $weights i32)
      (param $end i32) (param $factor f64)
    (local $factorPair v128)
    (local.set $factorPair (f64x2.splat (local.get $factor)))
    (block $fourDone
      (loop $four
        (br_if $fourDone (i32.gt_u (i32.add (local.get $dest) (i32.const 16)) (local.get $end)))
        (v128.store64_lane align=4 0 (local.get $dest)
          (f32x4.demote_f64x2_zero
            (f64x2.add
              (f64x2.promote_low_f32x4 (v128.load64_zero align=4 (local.get $dest)))
              (f64x2.mul (v128.load align=8 (local.get $weights)) (local.get $factorPair)))))
        (v128.store64_lane offset=8 align=4 0 (local.get $dest)
          (f32x4.demote_f64x2_zero
            (f64x2.add
              (f64x2.promote_low_f32x4 (v128.load64_zero offset=8 align=4 (local.get $dest)))
              (f64x2.mul (v128.load offset=16 align=8 (local.get $weights)) (local.get $factorPair)))))
        (local.set $dest (i32.add (local.get $dest) (i32.const 16)))
        (local.set $weights (i32.add (local.get $weights) (i32.const 32)))
        (br $four)))
    (block $pairDone
      (loop $pair
        (br_if $pairDone (i32.gt_u (i32.add (local.get $dest) (i32.const 8)) (local.get $end)))
        (v128.store64_lane align=4 0 (local.get $dest)
          (f32x4.demote_f64x2_zero
            (f64x2.add
              (f64x2.promote_low_f32x4 (v128.load64_zero align=4 (local.get $dest)))
              (f64x2.mul (v128.load align=8 (local.get $weights)) (local.get $factorPair)))))
        (local.set $dest (i32.add (local.get $dest) (i32.const 8)))
        (local.set $weights (i32.add (local.get $weights) (i32.const 16)))
        (br $pair)))
    (if (i32.lt_u (local.get $dest) (local.get $end))
      (then
        (f32.store (local.get $dest)
          (f32.demote_f64
            (f64.add (f64.promote_f32 (f32.load (local.get $dest)))
              (f64.mul (f64.load (local.get $weights)) (local.get $factor)))))))))
