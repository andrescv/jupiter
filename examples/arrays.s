##########
# Arrays #
##########
# Walks a .word array with a pointer, prints each element and the total.

.globl __start

.data
numbers: .word 7, 3, 12, -5, 20, 1
count:   .word 6

.rodata
sep:   .asciz " "
total: .asciz "\nTotal: "

.text
__start:
  la t0, numbers    # t0 = &numbers[0]
  lw t1, count      # t1 = number of elements
  li t2, 0          # t2 = sum

print_loop:
  beqz t1, finish
  lw a0, 0(t0)      # a0 = *t0
  add t2, t2, a0
  li a7, 1
  ecall             # print the element
  li a7, 4
  la a0, sep
  ecall
  addi t0, t0, 4    # advance to the next word
  addi t1, t1, -1
  j print_loop

finish:
  li a7, 4
  la a0, total
  ecall
  li a7, 1
  mv a0, t2
  ecall
  li a7, 11
  li a0, '\n'
  ecall

  li a7, 10
  ecall
