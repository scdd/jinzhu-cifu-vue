local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/dump.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local ports = m.ioport.ports
local function dump(tag)
  out:write("== "..tag.."\nIDATA:")
  for a=0,0x7F do out:write(string.format(" %02X", idata:read_u8(a))) end
  out:write("\nXDATA0:")
  for a=0,0x7F do out:write(string.format(" %02X", xdata:read_u8(a))) end
  out:write("\nXDATA1:")
  for a=0x80,0xFF do out:write(string.format(" %02X", xdata:read_u8(a))) end
  out:write("\n")
  for tagp,port in pairs(ports) do out:write("PORT ",tagp,"=",string.format("%02X",port:read()),"\n") end
  out:flush()
end
local fr=0
local f1 = ports[":P3"].fields["Coin In (投币)"]
emu.register_frame_done(function()
  fr=fr+1
  if fr==240 then dump("boot") end
  if fr==300 then f1:set_value(1) end
  if fr==308 then f1:set_value(0) end
  if fr==360 then dump("after-coin") end
  if fr>420 then out:close(); m:exit() end
end)
