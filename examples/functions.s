#############
# Functions #
#############
# Calling convention: arguments in a0-a7, result in a0, ra holds the return
# address. A function that calls another one must save ra (and any s registers
# it uses) on the stack.

.globl __start

.rodata
msg: .asciz "hypot2(3, 4) = "

.text
__start:
  li a0, 3
  li a1, 4
  call hypot2       # a0 = 3*3 + 4*4

  mv s0, a0
  li a7, 4
  la a0, msg
  ecall
  li a7, 1
  mv a0, s0
  ecall
  li a7, 11
  li a0, '\n'
  ecall

  li a7, 10
  ecall

# int square(int x) { return x * x; }  -- a leaf function: no stack frame needed
square:
  mul a0, a0, a0
  ret

# int hypot2(int a, int b) { return square(a) + square(b); }
hypot2:
  addi sp, sp, -16  # build a 16-byte aligned frame
  sw ra, 12(sp)     # save the return address
  sw s0, 8(sp)      # save s0 (callee-saved) before using it
  sw s1, 4(sp)

  mv s1, a1         # keep b across the first call
  call square       # a0 = a*a
  mv s0, a0
  mv a0, s1
  call square       # a0 = b*b
  add a0, a0, s0

  lw s1, 4(sp)
  lw s0, 8(sp)
  lw ra, 12(sp)
  addi sp, sp, 16   # tear down the frame
  ret
